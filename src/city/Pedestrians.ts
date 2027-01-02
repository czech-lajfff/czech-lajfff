import { isPalackehoSidewalk } from '../world/palackehoWalks';
import { ROAD_DECK_IDS } from '../world/highDecks';
import { QUAY_STEPS } from '../data/quaySteps';
import { attend, glances, sceneNear, stepSceneWatch, type Pose, type SceneSpot, type SceneWatch } from './sceneWatch';
import { WALKER_GAUGE } from '../roads/walkGauge';
import { isRailService } from '../roads/railYards';
import { bridgeWalker } from '../world/bridgeWalk';
import { Vector3 } from 'three';
import { Dogs } from './dogs';
import { cleanupPose, cleanupSpot, dogProfile, walkerChance, type Dog } from './dogLogic';
import { attention, personalSpace, type Attention } from './pedReactions';
import { PedHazards, pedHazardMemory } from './PedHazards';
import {
  fallHeading, fallenPedestrianContact, pedestrianFallStage, pedestrianFallLean, pedestrianFallVelocity,
  PED_DOWN_UNTIL, PED_GETUP_SECONDS, PED_IMPACT_COOLDOWN, PED_FALL_PLAYER_DAMPING, PED_FALL_BLOCK_RADIUS, PED_FALL_PLAYER_RADIUS,
  PED_FALL_REACTION_SECONDS, PED_FALL_RETURN_SPEED, vehicleImpactKnocksDown, vehicleTouchesPedestrian,
} from './pedFallLogic';
import type { PhysicsProps, PedestrianFallHandle } from '../physics/PhysicsProps';
import { PLAYER_MIN_SPEED } from './pedPlayer';
import { roadHazard, type RoadHazard } from './pedHazard';
import { avoidPoint, type SoftObstacle } from '../modes/manifestationLogic';
import type { RoadRec, AreaRec } from '../data/types';
import { CREST_WALK } from '../world/brickGatePlan';
import { RAMPART_WALKS } from '../world/vysehradGatesPlan';
import type { GameCtx } from '../core/ctx';
import { pointInArea } from '../world/Terrain';
import type { Seg } from '../world/Collision';
import { isBuildingPassage } from '../world/passageRoad';
import type { Trail } from '../world/trodden';
import { angleDiff, mulberry32 } from '../core/util';
import { RB_BUILD_MS } from '../core/workBudget';
import { EDGE, WAY, ROAD_CLASSES } from '../data/roadCodec.mjs';
import type { RoadGraph } from '../roads/RoadGraph';
import type { Crossing, CrossingIndex } from '../roads/crossings';
import { policeControlsCrossing, policePedestrianMayStart, type PoliceTrafficControl } from '../roads/trafficLogic';
import { greenLeft, ctrlOffset } from '../roads/signals';
import { GridIndex, bboxOf } from './spatial';
import { TrackIndex } from './trackIndex';
import { Closures, fleeFromAside, KEEP_CLEAR, MAX_WATCHING, spanAt, stepClosure, type Aside, type AsideWorld, type PathCuts } from './closures';
import {
  SIDEWALK_ROADS, FOOT_ROADS, offsetRuns, walkerClear, walkerSpot, pedTarget, packsUmbrella, pedUmbrella, runnerHours, polyArea, squareWeight, squareLoops,
  tramThreat, vehicleBlocksCrossing, transitBodyHit, signalEntry, holdForQueue, projectOnPolyline, cutPolyline, curveChords,
  densityCullCandidates, touristDestination, touristLuggageTrip, type LodgingTravelSite, type TransitBody, type TransitTravelSite, groundNear, mustMeasure,
} from './pedLogic';
import { DogWalks } from './dogWalks';
import { inHistoricCore } from './lampLayout';
import { pedestriansWith } from '../attractions/marathonCrowd';
import { CrowdPlaces, crowdOrigin, crowdSpots, nameBoost } from './crowdPlaces';
import { bridgeApproach, bridgeDistance, bridgeView, peakSeason, visitorDemand, visitorSection, visitorTarget, type BridgeDirection } from './charlesVisitors';
import { crowdTimeMultiplier } from './crowdTimeProfile';
import { TourWalkers } from './TourWalkers';
import { RainCover, type CoverTrip } from './rainCover';
import { PedRender, type PedDraw } from './PedRender';
import type { PeopleRenderer, PersonAppearance } from '../people/PeopleRenderer';
import { bodyOf, distinguishNeighbours, generatePerson, raiseHood, type CrowdOrigin, type DressWeather, type PersonLook } from '../people/generator';
import { needsRedress, outOfView, wornFor } from '../people/wardrobe';
import { COVERS_HAIR, WET, type Occasion } from '../people/wear';
import { pedOccasion } from './occasions';
import { MARKET_SQUARES, atBonfire, costumeHeads, festiveParty } from '../people/festive';
import { seasonalCarry, type Carried } from './seasonalCarry';
import { STATE, type PersonState } from '../people/rig';
import { ultraPeople } from '../people/ultra/ultraFlag';
import { UNDER_ONE, holdsRight, partyUmbrellas, shareUmbrellas } from './umbrella';
import { BODIES } from '../people/archetypes';
import {
  assertiveTemperament, BRAWL_COUNTER_DELAY, BRAWL_GUARD_SECONDS, BRAWL_KNOCKDOWN_SECONDS,
  BRAWL_PUNCH_RANGE, BRAWL_PUNCH_SECONDS, BRAWL_WITNESS_LIMIT, BRAWL_WITNESS_RANGE, chooseFightTarget,
  counterCost, fleeingDirection, playerRole, punchCost, punchImpact, shouldBreakFight, startsDefensiveFight,
  type BystanderReaction,
} from '../law/brawlLogic';
import type { IncidentRole } from '../law/wanted';
import { victimReaction, witnessReactions, type VictimReaction } from '../law/temperament';
import { t } from '../i18n';
import { publicHoliday } from '../attractions/calendar';
import { NpcChat } from './NpcChat';
import { createChatGroup, type ChatPlace } from './chatLogic';
import { textLanguage } from './chatLanguage';
import { groupTogether, partyReady, leaveGroup, type PedGroup } from './pedGroups';
import {
  ABREAST, canHold, childrenOut, clearOfBand, COUPLE_SHARE, followStep, gatherGroup, groupReach, groupShare, groupSize, familySlot, groupSlot, groupSpeed, playTarget, squareSlot,
  PAIR_LAT, SeedPool, SIDEWALK_LAT, STOP_CHANCE, STOP_SECONDS,
} from './pedGroupLogic';
import { freeShift, LANE_GAP, pickLane, STAND_GAP } from './pedSpacing';
import type { BodyKind } from '../people/archetypes';

/** přechod na trase chodce: konec k přechodu leží ve vzdálenosti s od začátku trasy */
interface XLink { c: Crossing; k: 0 | 1; s: number }
interface PedPath {
  pts: ArrayLike<number>; cum: number[]; len: number; bridge: boolean; loop: boolean; key: string;
  src: Source;
  /** Volná šířka na dvě protijdoucí dvojice i mimo okruh. */
  wide: boolean;
  /** Dosah od osy včetně prostoru pro jednotlivce na širokých trasách. */
  reach: number;
  /** nejvýš takhle daleko od trasy se jde, ať noha nezůstane za obrubníkem ve vozovce; bez omezení `undefined` */
  curb?: number;
  bends: number[];
  /** přechody na trase seřazené podle s */
  xs: XLink[];
  /** strana ulice: 1 = chodník vpravo od osy silnice, −1 vlevo, 0 = pěší cesta nebo plocha */
  side: number;
  /** trasa nahrazená přestavbou (po načtení silničního grafu) */
  dead: boolean;
  /** uzavřené úseky; po změně uzavírky v okolí se spočítají znovu */
  shut?: PathCuts;
}
interface Source { key: string; road?: RoadRec; area?: AreaRec; weight: number; paths?: PedPath[]; removed?: boolean }
interface PathSeg { path: PedPath; i: number }
/** úsek, na kterém chodník být nesmí: osa vozovky s provozem nebo tramvajové koleje a poloměr pásu */
interface BlockSeg { ax: number; az: number; bx: number; bz: number; r: number; other?: boolean }
interface DeviceAlertPoint { x: number; y: number; z: number }

/** chodec u přechodu: čeká na chodníku, pak jde po lomené čáře chodník – konec – konec – protější chodník */
interface PedCrossing {
  c: Crossing;
  walking: boolean;
  wait: number;
  q: number;
  pts: number[];
  /** odkud naposledy nešlo vykročit, protože v cestě do pruhu stála překážka */
  shut?: { x: number; z: number };
  cum: number[];
  len: number;
  to: { path: PedPath; s: number };
  speed: number;
  /** pruh na zebře (m od její osy, vpravo při chůzi od konce 0) a směr chůze (1 = od konce 0) */
  lane: number;
  way: 1 | -1;
}

interface BystanderResponse {
  kind: BystanderReaction;
  until: number;
  sourceX: number;
  sourceZ: number;
  flightDir: -1 | 1;
}

interface FightPose {
  kind: 'stagger' | 'punch' | 'down';
  startedAt: number;
  until: number;
}

interface StreetFight {
  id: string;
  target: Ped;
  role: IncidentRole;
  /** jak se napadený zachová; kdo zaútočil sám, ten se bije */
  temper: VictimReaction;
  stamina: number;
  mode: 'active' | 'down';
  nextPlayerStrikeAt: number;
  nextOpponentStrikeAt: number;
  guardUntil: number;
  downUntil: number;
  reported: boolean;
}

/** o kolik smí chodec popojít po široké cestě, než se znovu spočítá jeho stopa (paprsek k překážkám), a po kolika snímcích tak jako tak */
const LAT_REUSE = 0.2, LAT_REFRESH = 30;
/** o kolik smí být stopa chodce výš než trasa chodníku (m) */
const STEP_UP = 0.15;
/** o kolik smí být níž (m): obrubník ano, hrana nad mostovkou nebo pod zdí ne */
const STEP_DOWN = 0.35;
/** o kolik smí být při úhybu nové místo výš nebo níž (m) */
const EDGE_STEP = 0.5;
/** jak daleko od konce odvozeného chodníku se hledá zeď nebo sráz a po jakých krocích (m) */
const END_CHECK = 3, END_STEP = 0.5;
/** jak blízko hráče chodec u hrany ještě projde (m) a po jak dlouhém stání se otočí (s) */
const PASS_GAP = 0.5;
const STUCK_TURN = 2;
/** jak dlouho chodec nezkouší úhyb na stranu, kde narazil na hranu (s) */
const EDGE_HOLD = 2;
/** o kolik musí být hráč na druhé straně, aby chodec stranu úhybu vyměnil (m) */
const DODGE_SWAP = 0.6;
/** nejrychlejší úkrok stranou nad rychlost chůze (m/s) */
const SIDE_SPEED = 1.6;
/** do téhle vzdálenosti od kamery se stopa vedle chodníku kontroluje a po kolika metrech chůze znovu (m) */
const LANE_NEAR = 40, LANE_REUSE = 0.5;
/** totéž pro odsunutí od zdí a zábradlí u chodců dál od kamery */
const PUSH_REUSE = 0.2, PUSH_REFRESH = 15;

export interface Ped extends Attention {
  id: number;
  /** kde a jaká byla naposledy změřená výška pod nohama (`groundHolds`) */
  gx?: number; gy?: number; gz?: number;
  /** kde chodec ztratil zem svého patra (`sameFloor`) */
  lost?: { x: number; z: number };
  /** výsledek `groundY` při posledním měření za chůze (`sameFloor`) */
  seen?: number;
  /** naposledy spočítaná stopa na široké cestě (`walkingLat`) a pro co platí */
  latKept?: { path: PedPath; s: number; dir: number; closures: number; lat: number };
  /** stojí v jeho stopě vedle chodníku koruna zídky nebo svah a pro co to platí (`raisedLane`) */
  laneKept?: { path: PedPath; s: number; dir: number; lat: number; up: boolean };
  /** naposledy spočítané odsunutí od překážek: kde a o kolik (`pushedOut`) */
  push?: { x: number; z: number; dx: number; dz: number };
  /** pocitová teplota, na kterou je oblečený */
  worn: number;
  origin: CrowdOrigin;
  available: boolean;
  brawlEligible: boolean;
  assertive: boolean;
  defensiveFightUsed: boolean;
  reaction?: BystanderResponse;
  fightPose?: FightPose;
  phone?: boolean;
  posePhase?: number;
  /** předklání se pro hromádku po psovi */
  bending?: boolean;
  dog?: Dog;
  path: PedPath; s: number; dir: number; speed: number; x: number; z: number; y: number;
  runner?: boolean; walkSpeed?: number;
  talkLeft?: number;
  kind: BodyKind;
  /** s kým jde; první člen skupiny vede */
  group?: PedGroup;
  /** směr trasy, pro který platí `lat` (po obratu se strana přepočítá, aby chodec neposkočil) */
  latDir?: number;
  /** koho vede za ruku a kterou svou rukou (jen vedoucí skupiny) */
  hand?: { ped: Ped; side: 'left' | 'right' };
  /** na koho se při hovoru dívá (jen v Ultra) */
  gaze?: Ped;
  /** kam si dítě na náměstí nebo v parku zrovna běží */
  play?: { x: number; z: number; until: number; speed: number };
  /** dřív si dítě další místo ke hře nehledá (čas chodců, s) */
  playAgain?: number;
  /** Dočasné řízení postavy při doprovodu nebo hledání majitele. */
  favourStep?: (dt: number) => void;
  /** Aktivní pátrání chrání osobu před odebráním z davu; vyhýbání vozidlům dál zajišťuje běžná AI. */
  missionHold?: boolean;
  hazard: ReturnType<typeof pedHazardMemory>;
  startle?: { x: number; z: number };
  /** zásah záchranných složek v dohledu */
  sceneWatch?: SceneWatch;
  /** dění, na které má volný výhled, a kdy se výhled ověří znovu */
  notice?: SceneSpot; noticeAt?: number;
  /** kam se dívá, když ne na člověka (v Ultra i hlavou) */
  gazeAt?: { x: number; y: number; z: number };
  /** kam je natočený kvůli dění; k němu i zpátky se otáčí plynule */
  facing?: number;
  /** do kdy jde za vedoucím v zástupu, protože se vedle něj nevejde */
  narrow?: number;
  /** úhyb mu u hrany neprošel a do svého pruhu se ještě nevrátil */
  atEdge?: boolean;
  /** jak dlouho stojí, protože úhyb u hrany nemá volné místo (s) */
  stuck?: number;
  /** strana, kterou právě uhýbá (vůči směru chůze) */
  away?: number;
  /** do kdy je na té straně hrana */
  shutRight?: number; shutLeft?: number;
  /** do kdy jde po trase chodníku, protože vedle ní je koruna zídky (`raisedLane`) */
  coping?: number;
  cover?: CoverTrip; coverCheck?: number;
  /** ustoupil z uzavírky a čeká u ní */
  aside?: Aside; asideCheck?: number;
  lat: number; side: number; pause: number; viewHeading?: number; umbrella: boolean;
  /** koho kryje svým deštníkem, pod čím deštníkem jde a o kolik v dešti bez krytí přidal do kroku (jen Ultra) */
  shelters?: Ped; under?: Ped; rush?: number;
  /** natočení pro vykreslení (směr chůze, počítá simulace) a stav postavy (chůze, stání, čekání u přechodu) */
  h: number; state: PersonState;
  /** rychlost (m/s), auta z ní poznají, kam chodec na přechodu jde */
  vx: number; vz: number;
  /**
   * vzhled po celou dobu života chodce: postava ze semínka a počasí při vzniku (`generatePerson`), barva deštníku
   * ze semínka; nezávisle na id postavy a pořadí v seznamu
   */
  seed: number; look: PersonLook; umbrellaColor: number;
  /** proč je venku; určuje oblečení i po převlečení */
  occasion: Occasion;
  /** Kufr má turista po celou cestu k ubytování nebo ke stanici. */
  luggage?: boolean;
  /** taška s dárky v adventu, pomlázka na Velikonoční pondělí */
  carried?: Carried;
  travelGoal?: { x: number; z: number }; travelDone?: boolean;
  /** stav vykreslení (PedRender) */
  draw: PedDraw | null;
  /** přechod, u kterého chodec čeká nebo po kterém jde */
  xing: PedCrossing | null;
  /** naposledy použitý přechod a jak dlouho ho znovu nepoužije */
  lastX: Crossing | null; lastXt: number;
  /** ochrana proti opakovanému počítání jednoho střetu */
  hitCd: number;
  /** dočasný pád, včetně volitelného Rapier ragdollu */
  fall?: { elapsed: number; handle: PedestrianFallHandle | null };
  returnFromFall?: { until: number; x: number; z: number };
}

/** auto provozu, jak ho vidí chodci (AiCar v Traffic.ts to splňuje) */
export interface PedCar { x: number; y: number; z: number; h: number; spec: { capsuleHalf: number; capsuleRadius: number } }

/** napojení chodců na silnice po načtení grafu (roads.ready) */
export interface PedRoads {
  graph: RoadGraph;
  crossings: CrossingIndex;
  /** čas semaforů (s) */
  signalTime: () => number;
  signalGreenLeft?: (ctrl: number, group: 0 | 1) => number | null;
  /** Police directions override signals; pedestrians already crossing finish their crossing. */
  policeControl?: () => PoliceTrafficControl | null;
  siren: () => (PedCar & { v: number; spec: { length: number; width: number } }) | null;
  /** auta provozu (střety, měření) */
  cars: () => readonly PedCar[];
  /** vozidla MHD na silnici: střed, směr, rychlost, délka a druh */
  transit: () => readonly (TransitBody & { kind: string })[];
  /** osy jízdních drah tramvají a autobusů [x, z, …] (kudy vozy MHD jezdí) a délka vozu */
  tracks: () => readonly { pts: ArrayLike<number>; length: number }[];
}

/** Vzdálenost od dveří nebo vstupu stanice, kde turista s kufrem vejde dovnitř (m) */
const TRAVEL_DOOR = 6;
/** na jakém kusu trasy před lomem a za ním se chodec natáčí, m */
const CORNER = 1.5;
/** od této výšky (m) unese dítě vlastní malý deštník */
const BIG_CHILD = 1.3;
/** pás mezi dvěma vozovkami užší než tolik metrů je dělicí ostrůvek, ne chodník */
const MEDIAN = 6;

export interface PedestrianTravelSites {
  lodgings: readonly LodgingTravelSite[];
  stations: readonly TransitTravelSite[];
}

function mkPath(pts: ArrayLike<number>, src: Source, bridge: boolean, loop: boolean, side = 0): PedPath {
  const cum = [0];
  for (let i = 2; i < pts.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]));
  // Dvojice potřebuje od osy po rameno až 1,22 + 0,35 m. Ulice s chodníky mají ve w šířku vozovky.
  const road = src.road;
  const wide = loop || !!road && !side && !road.bp && !road.arc && !road.tunnel && !road.tram &&
    (road.t === 'footway' || road.t === 'pedestrian') && road.w >= 3.2;
  const reach = !wide ? FOOT_LAT : loop ? 2 : Math.max(PAIR_LAT, Math.min(3.6, road!.w * 0.36));
  // V ostrém lomu by se vnitřní stopa vzdálená několik metrů vracela proti směru chůze.
  const bends: number[] = [];
  if (reach > PAIR_LAT) {
    const end = cum.length - 1;
    for (let i = loop ? 0 : 1; i < end; i++) {
      const prev = i || end;
      const ax = pts[2 * prev] - pts[2 * prev - 2], az = pts[2 * prev + 1] - pts[2 * prev - 1];
      const bx = pts[2 * i + 2] - pts[2 * i], bz = pts[2 * i + 3] - pts[2 * i + 1];
      if (ax * bx + az * bz < 0.9 * (cum[prev] - cum[prev - 1]) * (cum[i + 1] - cum[i])) bends.push(cum[i]);
    }
  }
  return { pts, cum, len: cum[cum.length - 1], bridge, loop, wide, reach, bends, key: src.key, src, side, xs: [], dead: false };
}

/** délky od začátku lomené čáry */
function lengths(pts: readonly number[]): number[] {
  const cum = [0];
  for (let i = 2; i < pts.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]));
  return cum;
}

/** rezerva chodníku od kraje zúžené desky; kryje i zuby obrysu mezi vzorky trasy po 5 m */
const DECK_MARGIN = 0.5;
/**
 * Odhadnuté chodníky u předmostí na nábřeží E. Beneše, kde výška po trase skáče: přes ústí křižovatky u Štefánikova mostu
 * o 0,5 m mezi nakresleným povrchem a mostovkou a dolů na spodní nábřeží, u Čechova mostu o 2 m do zářezu a zpět,
 * u Štefánikova mostu o 6 m přes portál Letenského tunelu, o 1,2 m přes hranu rampy a o 1 m na konci mostní desky.
 * Trasa tam nevede (`tests/unit/pedBeneseSteps.test.ts`).
 */
const SIDE_STEPS: readonly { id: number; side: 1 | -1 | 0; inside: (x: number, z: number) => boolean }[] = [
  // přes chodník nábřeží vede hrb dlažby nábřeží vysoký až 7 m: chodec by po něm lezl nebo z něj spadl
  { id: 141493852, side: 0, inside: (x) => x > 290 && x < 334 },
  { id: 904256663, side: 1, inside: () => true },
  // Liberecká: krátký kus ulice mezi mosty, jeho severní chodník leží na nájezdu cizího mostu (schod 1,7 m)
  { id: 562596244, side: 1, inside: () => true },
  { id: 4086164, side: 1, inside: () => true },
  { id: 905438641, side: 1, inside: () => true },
  { id: 22897804, side: 1, inside: (x) => x > 345 && x < 361 },
  // jižní chodník vede po hraně zdi nad nábřežím: chodec z něj padal o 3,5 m
  { id: 1215035748, side: 1, inside: () => true },
  { id: 856871032, side: 0, inside: (x) => x > 296 && x < 301 },
  { id: 115721672, side: 1, inside: (x, z) => x > -412.5 && x < -404.3 && z > -698 && z < -685 },
  // chodníky u Čechova mostu a nad Štefánikovým mostem vedou místy přes schod povrchu o 0,6 až 3 m: trasa se tam přeruší
  ...([[28159126, 1, -488, -631.6], [28159126, 1, -459.2, -638.3], [28159126, 1, -366.6, -683], [28159126, -1, -418.5, -670.5], [4086162, 1, 343, -881.4], [4086163, 1, 194.8, -831.2], [1330732406, 1, 229.4, -845.1], [4086163, 1, 233, -853.8], [1330732406, -1, 232.8, -854.8], [52953332, 1, 175.7, -820.8]] as const)
    .map(([id, side, cx, cz]) => ({ id, side, inside: (x: number, z: number) => Math.hypot(x - cx, z - cz) < 1.5 })),
];
/** nejvyšší rychlost úkroku od uzavírky (m/s) */
const SIDESTEP = 1.2;
/**
 * Chodník 856871032 u Štefánikova mostu vede po desce až 3 m nad výškou ulice z DMR a jeho osa z OSM leží těsně
 * u hrany směrem k vozovce. Chodci proto v tomto úseku stojí na horní ploše a trasa je o metr dál od hrany.
 */
const DECK_WALK = 856871032;
const onDeckWalk = (id: number | undefined, x: number): boolean => id === DECK_WALK && x > 300 && x < 362;
const inwardOnDeck = (pts: ArrayLike<number>): number[] => Array.from(pts, (v, i) => i % 2 && pts[i - 1] > 300 && pts[i - 1] < 360 ? v - 1 : v);
const REJOIN_SPEED = 2.4;
/** o kolik smí být zem nad vlastní výškou ulice, aby po ní ještě vedl odvozený chodník (m) */
const BANK_HEIGHT = 2.5;
/** největší změna výšky, kterou při chůzi zvládne krok, nad rámec svahu 1 : 1 (m); jinak jde o jiné patro */
const FLOOR_STEP = 0.7;
/** po kolika metrech bez země svého patra chodec přijme jinou (m); ostrůvky terénu u zdí mají do 4 m */
const FLOOR_KEEP = 6;
/** dál od minulého měření jde o přesazení, ne o chůzi (m) */
const FLOOR_JOIN = 2;
const stands = (p: Ped): boolean => !p.xing && !p.fall && Math.hypot(p.vx, p.vz) < 0.05;

/** pravděpodobnost, že chodec u přechodu na své trase přejde */
const P_CROSS = 0.6;
/** čas (ms) za snímek pro stavbu nových tras */
const BUILD_BUDGET_MS = 0.8;
/** z kolika náhodných lidí se po jednom za snímek připraví účesy; víc už skoro nic nového nepřinese */
const HAIR_SAMPLES = 600;
/** max. vzdálenost konce přechodu od trasy chodníku (m) */
const LINK_DIST = 4.5;
/** posuny po trase, když od nejbližšího bodu ke konci přechodu brání překážka (m, nejdřív co nejblíž) */
const LINK_SHIFTS = [0, -1, 1, -2, 2, -3, 3];
/** o kolik nejvýš se chodník ve svahu přitáhne k ulici kvůli zdi; dál už je vozovka (m) */
const SIDEWALK_PULL = 0.8;
/** o kolik se musí chodec před zdí posunout, než se znovu zkusí, jestli už může vykročit (m) */
const RECHECK_STEP = 0.3;
const ROAD_KINDS = new Set(['tram', 'bus', 'trolleybus']);

/** odkud honička chodce vyžene z vozovky (m): auto ujede tuhle vzdálenost asi za tři sekundy */
const CHASE_REACH = 50;
/** Nejrychlejší otočení k dění a zpátky (rad/s). */
const TURN_RATE = 3.5;
function turnTo(from: number, to: number, dt: number): number {
  const off = angleDiff(from, to), most = TURN_RATE * dt;
  return from + Math.max(-most, Math.min(most, off));
}

/** o kolik musí být nakreslená ulice nad nohama na zasypané mostovce, aby se chodec zvedl (m) */
const BURIED = 0.1;
/**
 * Chodci: postavy z C1 (`game.people`) na chodnících podél silnic (odsazení podle šířky, ořez o budovy),
 * na pěších cestách, náměstích a v parcích. Hustota podle času, počasí a místa, deštníky v dešti, oblečení podle
 * počasí při vzniku chodce. Data po dlaždicích: addChunk(key, roads, areas) / removeChunk(key). Vykreslení je
 * v `PedRender.ts`.
 * Po načtení silničního grafu (setRoads) se trasy přeruší na vozovkách aut a spojí přes přechody:
 * chodec u přechodu počká na bezpečnou mezeru (nesemaforový) nebo na zelenou a auta mu dají přednost.
 */
export class Pedestrians {
  static readonly MAX = 180;
  /** násobič hustoty (nastavení kvality) */
  density = 1;
  /** tvrdý početní strop zvolený kvalitou; božský režim ho může násobit, nikdy překročit */
  densityLimit = Pedestrians.MAX;
  /** stojící diváci akcí v okolí bodu; počítají se do stropu chodců */
  standing: ((x: number, z: number) => number) | null = null;
  /** lidé, kteří stojí u pultů vánočního trhu místo chodců (city/ultra/marketPeople.ts) */
  reserved = 0;
  /** místa obsazená davem akce (Silvestr na Staroměstském nám.): chodci tam nevznikají a vzdálení odejdou */
  occupied: ((x: number, z: number) => boolean) | null = null;
  /** led kluziště: trasy chodců se před mantinelem přeruší, i když cesta z OSM vede přes něj */
  closed: ((x: number, z: number) => boolean) | null = null;
  /** déšť 0–1 (deštníky, méně lidí) a faktor počasí pro hustotu – nastavuje CityLife */
  rain = 0;
  weatherFactor = 1;
  /**
   * počasí pro oblečení nových chodců (teplota, srážky, měsíc 1–12) – nastavuje CityLife po prvním výpočtu počasí;
   * do té doby chodci nevznikají
   */
  dress: DressWeather | null = null;
  readonly view: PedRender;
  readonly chat: NpcChat;
  /** počty pro testy: přejití, vzdání čekání, střety s auty, tramvajemi a autobusy */
  readonly stats = { crossed: 0, gaveUp: 0, pedHits: 0, tramHits: 0, busHits: 0, crossingHits: 0, knockdowns: 0, ragdolls: 0 };
  /** Changes when the mapped pedestrian graph changes or road crossings become available. */
  walkVersion = 0;
  /** Observed local response to a short device disturbance (separate from collision/safety statistics). */
  readonly deviceReactions = { looks: 0, slows: 0 };
  private readonly deviceAlerts: { x: number; z: number; y: number; until: number }[] = [];
  private peds: Ped[] = [];
  private pedSerial = 0;
  private fightSerial = 0;
  private fight: StreetFight | null = null;
  private witnessIds = new Set<number>();
  private fightCandidates: Ped[] = [];
  private watchCheckedAt = -Infinity;
  private watchedCache = false;
  private sources = new GridIndex<Source>(80);
  private segs = new GridIndex<PathSeg>(24);
  /** jízdní dráhy tramvají a autobusů (osy vozů z tras MHD); chodník podél nich se přeruší */
  private tracks = new TrackIndex(40);
  private built = new Set<Source>();
  private rebuildQueue: Source[] = [];
  /** zdroje v okolí hráče, jejichž trasy se ještě nepostavily (od nejvzdálenějšího, pop = nejbližší) */
  private pending: Source[] = [];
  private roads: PedRoads | null = null;
  private crossingWays = new Set<number>();
  private readonly lanes = new WeakMap<RoadRec, Lanes>();
  private timer = 0;
  private hitTimer = 0;
  /** čas chodců (s), pro pozdržení u přechodů */
  private now = 0;
  private transitNow: readonly (TransitBody & { kind: string })[] | null = null;
  private readonly hazards: PedHazards;
  private readonly hazardTracks = (x: number, z: number, r: number, out: BlockSeg[]) => this.tracks.query(x, z, r, out, false);
  private rnd = mulberry32(77);
  /** semínka vzhledu (vlastní proud, aby vzhled neovlivňoval simulaci) */
  private lookRnd = mulberry32(78);
  private readonly pool = new SeedPool(() => Math.floor(this.lookRnd() * 0x100000000),
    (seed) => BODIES[bodyOf(seed)].kind);
  private chatSeed = 726151;
  /** dítě si vybralo nový cíl běhu (zvuk dětské hry) */
  onPlay: ((x: number, y: number, z: number) => void) | null = null;
  private tmpEnd = { x: 0, z: 0 };
  private tmpNear: Crossing[] = [];
  private readonly playerMotion = { x: 0, y: 0, z: 0, vx: 0, vz: 0 };
  private lastTravelSites = -Infinity;
  private travelSitesCache: PedestrianTravelSites = { lodgings: [], stations: [] };
  private softObstacles: readonly SoftObstacle[] = [];
  /** co se v okolí děje a do kdy to lidi zajímá */
  private readonly scenes = new Map<SceneSpot, number>();
  private readonly pose: Pose = { turn: 0, head: false };
  private renderVisible = true;

  /** vstupy do metra a zastávky MHD: kolem nich víc chodců */
  private places: CrowdPlaces;
  readonly cover: RainCover;
  /** je místo pod střechou (world/roofs.ts)? */
  roofed: (x: number, z: number, y: number) => boolean = () => false;
  readonly tours = new TourWalkers();
  /** uzavírky pro chodce (závod, trh, zásah) */
  readonly closures = new Closures();
  private readonly asideWorld: AsideWorld<Ped> = {
    closures: this.closures, now: 0, rnd: () => this.rnd(), cuts: (ped) => this.shutOf(ped.path),
    free: (ped, x, z, party) => this.freeAside(ped, x, z, party),
    home: (ped) => { const p = this.sample(ped.path, ped.s); return { x: p.x, z: p.z }; },
    watching: (x, z) => this.peds.reduce((n, q) => n + (q.aside && Math.hypot(q.aside.x - x, q.aside.z - z) < 12 ? 1 : 0), 0),
    nearest: (ped) => projectOnPolyline(ped.path.pts, ped.path.cum, ped.x, ped.z).s,
    settle: (ped) => this.settleOnPath(ped, projectOnPolyline(ped.path.pts, ped.path.cum, ped.x, ped.z).s),
  };

  readonly dogs: Dogs;
  constructor(private ctx: GameCtx, people: PeopleRenderer, lamps: (x:number,z:number) => {x:number; z:number}[] = () => [],
    private readonly travelSites: () => PedestrianTravelSites = () => ({ lodgings: [], stations: [] }),
    private physics?: PhysicsProps) {
    this.dogs = new Dogs(ctx, lamps);
    this.hazards = new PedHazards(ctx);
    this.cover = new RainCover(ctx);
    this.view = new PedRender(people, Pedestrians.MAX);
    this.view.posts = (x, z, r, y) => ctx.collision.vehicleObstaclesNear(x, z, r, y, 0.5).map((o) => ({ x: o.x, z: o.z, r: o.radius }));
    const palm = new Vector3();
    this.dogs.hand = (p, out) => {
      if (!p.draw || p.draw.id < 0) return false;
      people.posedHandPoint(p.draw.id, palm, true); out.x = palm.x; out.y = palm.y; out.z = palm.z;
      return true;
    };
    this.dogs.prepare = (o) => people.prepare?.(o) ?? Promise.resolve();
    this.chat = new NpcChat(ctx);
    this.places = new CrowdPlaces(crowdSpots(ctx.transit.metroStations, ctx.transit.routes));
    this.closures.onChange = (x0, z0, x1, z1) => {
      for (const src of this.sources.query((x0 + x1) / 2, (z0 + z1) / 2, Math.max(x1 - x0, z1 - z0) / 2)) for (const p of src.paths ?? []) p.shut = undefined;
    };
    this.hazards.onKnockdown = (ped, nx, nz, speed) => this.startFall(ped, nx, nz, speed);
    ctx.scene.add(this.view.umbrellas, this.view.luggage, this.view.phones, this.view.crosiers, this.view.carried);
  }

  /** Nearby pedestrians briefly glance at a simulated device disturbance and reduce walking speed. */
  alertAt(x: number, z: number, duration = 8): void {
    this.deviceAlerts.push({ x, z, y: this.ctx.terrain.heightAt(x, z), until: this.now + duration });
    if (this.deviceAlerts.length > 12) this.deviceAlerts.shift();
  }

  private alertNear(x: number, y: number, z: number): DeviceAlertPoint | null {
    let best: DeviceAlertPoint | null = null, bestD = 24 * 24;
    for (const alert of this.deviceAlerts) {
      if (alert.until <= this.now || Math.abs(alert.y - y) > 4) continue;
      const d = (alert.x - x) ** 2 + (alert.z - z) ** 2;
      if (d < bestD) { bestD = d; best = alert; }
    }
    return best;
  }

  get runners(): number { return this.peds.filter(p => p.runner && runnerHours(this.ctx.time.hours)).length; }

  /**
   * Napojení na silniční graf (po roads.ready): vyřadí cesty přechodů ze zdrojů (dlaždice je mají jako footway,
   * třídu crossing zná jen roads.bin) i chodce na nich a už postavené trasy po dávkách přestaví (řez na vozovkách,
   * přechody).
   */
  setRoads(r: PedRoads): void {
    this.walkVersion++;
    this.roads = r;
    const d = r.graph.d, cw = ROAD_CLASSES.indexOf('crossing');
    for (let i = 0; i < d.ways.id.length; i++) if (d.ways.cls[i] === cw) this.crossingWays.add(d.ways.id[i]);
    const gone = this.sources.removeWhere((s) => !!s.road && this.crossingWays.has(s.road.id));
    for (const s of gone) { s.removed = true; this.built.delete(s); }
    this.retainPeds((p) => p.missionHold || !p.path.src.removed);
    // jízdní dráhy MHD: osa koleje a v obloucích i tětivy rovného vozu (úseky sdílené více linkami jen jednou)
    const seen = new Set<string>();
    const addSegs = (p: ArrayLike<number>, stride: number) => {
      for (let i = 0; i + 3 < p.length; i += stride) {
        const a = `${Math.round(p[i])},${Math.round(p[i + 1])}`, b = `${Math.round(p[i + 2])},${Math.round(p[i + 3])}`;
        const key = a < b ? a + ';' + b : b + ';' + a;
        if (seen.has(key)) continue;
        seen.add(key);
        const sg = { ax: p[i], az: p[i + 1], bx: p[i + 2], bz: p[i + 3], r: TRANSIT_BAND };
        this.tracks.add('mhd', sg, Math.min(sg.ax, sg.bx), Math.min(sg.az, sg.bz), Math.max(sg.ax, sg.bx), Math.max(sg.az, sg.bz));
      }
    };
    for (const t of r.tracks()) { addSegs(t.pts, 2); addSegs(curveChords(t.pts, t.length), 4); }
    this.rebuildQueue = [...this.built];
  }

  /** Na náměstí přibyly nebo zmizely překážky (vánoční trh): jeho trasy se postaví znovu podle kolize. */
  rerouteSquare(x: number, z: number): void {
    for (const src of this.built) if (src.area && pointInArea(x, z, src.area) && !this.rebuildQueue.includes(src)) this.rebuildQueue.push(src);
  }

  /** Kluziště se postavilo nebo zmizelo: znovu se postaví trasy, které k němu zasahují. */
  rerouteNear(x: number, z: number, r: number): void {
    for (const src of this.sources.query(x, z, r)) if (src.paths && !this.rebuildQueue.includes(src)) this.rebuildQueue.push(src);
  }

  private shutOf(path: PedPath): PathCuts { return path.shut ??= this.closures.cuts(path); }

  /** Dá se k místu u uzavírky rovně dojít a stát na něm? */
  private freeAside(ped: Ped, x: number, z: number, party: readonly Ped[]): boolean {
    const { collision, terrain } = this.ctx, y = this.groundY(ped.path, x, z), d = Math.hypot(x - ped.x, z - ped.z);
    if (Math.abs(y - ped.y) > 1 || (!ped.path.bridge && terrain.isWater(x, z)) || collision.inside(x, z, y + 0.5) || collision.resolve(x, z, 0.3, y, 1.8).hit) return false;
    if (d > 0.05 && collision.rayDistance(ped.x, ped.z, x, z, ped.y + 1) < d - 0.01) return false;
    if (this.roads && this.roadBands(x, z, 6).some((b) => this.closures.open((b.ax + b.bx) / 2, (b.az + b.bz) / 2, ped.path.bridge) && !clearOfBand(x, z, x, z, b, b.r))) return false;
    return !this.peds.some((q) => !party.includes(q) && Math.hypot((q.aside?.x ?? q.x) - x, (q.aside?.z ?? q.z) - z) < STAND_GAP && (q.aside || stands(q)));
  }

  /** O kolik má celá skupina (nebo chodec) jít dál od uzavírky, podél které vede její trasa. */
  private clearLat(ped: Ped, at: { x: number; z: number }, nx: number, nz: number, keep: number, slots: PedGroup | undefined): number {
    // uvnitř uzavřeného úseku se nedá odstoupit jen stranou, tam vede stepClosure
    if (!this.closures.size || !this.shutOf(ped.path).near || spanAt(this.shutOf(ped.path), ped.s)) return 0;
    let shift = 0;
    for (const p of slots?.members ?? [ped]) {
      const lat = slots ? this.slotOf(p, slots, false).lat : keep, x = at.x + nx * lat, z = at.z + nz * lat;
      const q = this.closures.pushOut(x, z, ped.path.bridge, KEEP_CLEAR), by = (q.x - x) * nx + (q.z - z) * nz;
      if (Math.abs(by) > Math.abs(shift)) shift = by;
    }
    return shift;
  }

  /** Gentle pedestrian detours around non-colliding God-mode figures. */
  setSoftObstacles(obstacles: readonly SoftObstacle[]): void { this.softObstacles = obstacles; }

  /**
   * Něco se děje (zásah, požár, nehoda, honička): kolemjdoucí drží odstup, dívají se a část se zastaví. Místo smí vlastník průběžně
   * měnit; vrácená funkce zájem ukončí, se `seconds` skončí i sám.
   */
  watchScene(spot: SceneSpot): () => void {
    this.scenes.set(spot, spot.seconds ? this.now + spot.seconds : Infinity);
    return () => { this.scenes.delete(spot); };
  }

  /** Všiml si dění? Výhled se ověřuje dvakrát za sekundu a jen v dosahu. */
  private noticeScene(ped: Ped): void {
    const spot = this.scenes.size ? sceneNear(this.scenes.keys(), ped.x, ped.y, ped.z) : null;
    if (!spot) { ped.notice = undefined; ped.noticeAt = 0; return; }
    if (ped.noticeAt && this.now < ped.noticeAt && (!ped.notice || ped.notice === spot)) return;
    ped.noticeAt = this.now + 0.45 + (ped.seed % 10) * 0.01;
    // poslední metr nerozhoduje: hořící dům nebo auto stojí přímo u kolize
    const at = spot.focus ?? spot, d = Math.hypot(at.x - ped.x, at.z - ped.z);
    ped.notice = this.ctx.collision.rayDistance(ped.x, ped.z, at.x, at.z, ped.y + 1.5) > d - 1.2 ? spot : undefined;
  }

  /** Kdo o dění ví, otočí se k němu: stojící celým tělem, jdoucí trupem a hlavou. */
  private attendScene(ped: Ped, dt: number): void {
    ped.gazeAt = undefined;
    const spot = ped.notice ?? (ped.sceneWatch?.over ? ped.sceneWatch.spot : undefined);
    if (!spot || ped.reaction || ped.fall || ped.returnFromFall || ped.hazard.active || ped.startle || ped.greeting || ped.bending || ped.favourStep || ped.play
      || (ped.talkLeft ?? 0) > 0 || ped === this.fight?.target || ped.state === STATE.RUN) { this.turnBack(ped, dt); return; }
    const at = spot.focus ?? spot, still = Math.hypot(ped.vx, ped.vz) < 0.05;
    const { turn, head } = attend(angleDiff(ped.h, Math.atan2(at.x - ped.x, at.z - ped.z)), still, !!spot.passing || glances(ped.seed, this.now), this.pose);
    ped.facing = turnTo(ped.facing ?? ped.h, ped.h + turn, dt);
    ped.h = ped.facing;
    if (head) ped.gazeAt = { x: at.x, y: spot.focus ? at.y : spot.y + 0.9, z: at.z };
  }

  /** Blíží se honička? Do vozovky se nevstupuje a kdo na ní je, přidá do kroku. */
  private chaseNear(ped: Ped): boolean {
    for (const s of this.scenes.keys()) if (s.passing && Math.abs(s.y - ped.y) < 4 && Math.hypot(s.x - ped.x, s.z - ped.z) < CHASE_REACH) return true;
    return false;
  }

  /** Dění skončilo: plynule zpátky do směru chůze. Kdo utíká, padá nebo mluví s hráčem, otočí se hned. */
  private turnBack(ped: Ped, dt: number): void {
    if (ped.facing === undefined) return;
    if (ped.reaction || ped.fall || ped.hazard.active || ped.state === STATE.RUN || (ped.talkLeft ?? 0) > 0 || Math.abs(angleDiff(ped.facing, ped.h)) < 0.05) { ped.facing = undefined; return; }
    ped.h = ped.facing = turnTo(ped.facing, ped.h, dt);
  }

  addChunk(key: string, roads: RoadRec[], areas: AreaRec[]): void {
    this.walkVersion++;
    this.removeChunk(key);
    const parkingNoWalk = this.ctx.world.manifest.parkingNoWalk;
    for (const r of roads) {
      const passage = isBuildingPassage(r);
      if ((!passage && r.tunnel) || r.p.length < 4) continue;
      const side = SIDEWALK_ROADS.has(r.t), foot = FOOT_ROADS.has(r.t);
      if (!passage && ((!side && !foot) || (side && parkingNoWalk?.[r.id] === 3))) continue;
      // přechod je spojnice mezi trasami chodníků, ne trasa
      if (this.crossingWays.has(r.id) || isRailService(r.id) || (QUAY_STEPS.has(r.id) && !this.ctx.collision?.bridges?.jiraskuvStairs)) continue;
      const b = bboxOf(r.p);
      const len = Math.hypot(b[2] - b[0], b[3] - b[1]);
      // Královská cesta a rušné ulice centra, okolí metra a zastávek (crowdPlaces.ts)
      const boost = Math.max(nameBoost(r.name, inHistoricCore((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)), this.places.along(r.p));
      // Hlavní úsek Karlova mostu měří přes 300 m. Podle délky obsadíme i vzdálenou polovinu.
      const maxWeight = r.bridge && r.name === 'Karlův most' ? 6 : 3;
      this.sources.add(key, { key, road: r, weight: (r.t === 'pedestrian' ? 2 : 1) * Math.min(maxWeight, 0.3 + len / 60) * boost }, b[0], b[1], b[2], b[3]);
    }
    for (const a of areas) {
      if (a.k !== 'square' && a.k !== 'plaza' && a.k !== 'park') continue;
      const b = bboxOf(a.p);
      const size = Math.sqrt((b[2] - b[0]) * (b[3] - b[1]));
      if (size < 20) continue;
      const m2 = polyArea(a.p);
      const cx = (b[0] + b[2]) / 2, cz = (b[1] + b[3]) / 2;
      const areaWeight = a.k === 'park'
        ? 1.2 * Math.min(3, size / 60)
        : squareWeight(a.k, m2, inHistoricCore(cx, cz));
      // Na Václavském náměstí se kandidáti dělí mezi plochu náměstí a souběžné chodníky.
      const plazaBoost = a.k === 'plaza' && a.name === 'Václavské náměstí' ? 1.5 : 1;
      const weight = areaWeight * this.places.at(cx, cz) * plazaBoost;
      this.sources.add(key, { key, area: a, weight }, b[0], b[1], b[2], b[3]);
    }
  }

  removeChunk(key: string): void {
    this.walkVersion++;
    for (const s of this.sources.removeChunk(key)) { s.removed = true; this.built.delete(s); }
    this.segs.removeChunk(key);
    this.retainPeds((p) => p.missionHold || (p.path.key !== key && !(p.xing && (p.xing.to.path.key === key || p.xing.c.tile === key))));
  }

  /** Current OSM road paths used for a short-lived sports route, including only mapped crossings between paths. */
  walkPathsNear(x: number, z: number, radius: number): { id: number; t: 'footway'; p: ArrayLike<number> }[] {
    const steps = this.walkPathsNearSteps(x, z, radius);
    for (;;) { const step = steps.next(); if (step.done) return step.value; }
  }

  /** The same path collection, with pause points between sources and paths. */
  *walkPathsNearSteps(x: number, z: number, radius: number): Generator<void, { id: number; t: 'footway'; p: ArrayLike<number> }[]> {
    const roads = this.roads;
    if (!roads || this.rebuildQueue.length) return [];
    const result: { id: number; t: 'footway'; p: ArrayLike<number> }[] = [];
    const linked = new Map<Crossing, Set<0 | 1>>();
    for (const source of this.sources.query(x, z, radius)) {
      yield;
      if (!source.road) continue;
      for (const path of this.build(source)) {
        yield;
        if (path.dead || source.removed) continue;
        result.push({ id: source.road.id, t: 'footway', p: path.pts });
        for (const link of path.xs) {
          let ends = linked.get(link.c);
          if (!ends) { ends = new Set(); linked.set(link.c, ends); }
          ends.add(link.k);
        }
      }
    }
    for (const [crossing, ends] of linked) {
      yield;
      if (!crossing.alive || !ends.has(0) || !ends.has(1)) continue;
      const a = roads.crossings.end(crossing, 0), b = roads.crossings.end(crossing, 1);
      result.push({ id: -crossing.id - 1, t: 'footway', p: [a.x, a.z, b.x, b.z] });
    }
    return result;
  }

  /** postaví chodníky pro zdroj (líně, při prvním použití) */
  private build(src: Source): PedPath[] {
    if (src.paths) return src.paths;
    const col = this.ctx.collision, ter = this.ctx.terrain;
    let out: PedPath[] = [];
    const r = src.road;
    if (r) {
      const bridge = !!r.bridge;
      if (SIDEWALK_ROADS.has(r.t) && !isBuildingPassage(r)) {
        // na mostě po chodníku mostovky; vlastní modely mostů ho mohou mít blíž k ose
        const { walk, inner } = bridgeWalker(r.w);
        const base0 = bridge ? walk : r.w / 2 + (r.t === 'living_street' ? -0.4 : 1.1);
        const noWalk = this.ctx.world.manifest.parkingNoWalk?.[r.id] ?? 0;
        for (const side of [1, -1] as const) {
          if (noWalk & (side === 1 ? 2 : 1)) continue;
          // stání podél ulice (pkR vpravo od směru cesty, pkL vlevo): chodník až za zaparkovanými auty
          const base = (side === 1 ? r.pkR : r.pkL) && !bridge ? base0 + (r.pkT ? 2 : 1) : base0;
          const tram = this.ctx.world.tramClear, flags = this.wayFlags(r.id);
          const at = { src, bridge } as PedPath;
          const lanes = this.lanesNear(r, bridge);
          const walked = !!(flags & (side === 1 ? WAY.SIDEWALK_R : WAY.SIDEWALK_L));
          const runs = offsetRuns(r.p, side, 5, (cx, cz, nx, nz) => {
            const y = ter.heightAt(cx, cz) + 1;
            const ex = cx + nx * (base + 0.7), ez = cz + nz * (base + 0.7);
            const d = col.rayDistance(cx, cz, ex, ez, y);
            let o = Math.min(base, d - 0.7);
            if (bridge && o > inner && col.bridges.deckAt(cx + nx * o, cz + nz * o) === null) o = inner;
            // Deska zúžená pod šířku silnice (Liberecká): chodník vedle ní visí nad zemí, patří dovnitř s rezervou od kraje.
            const mid = bridge && ROAD_DECK_IDS.includes(r.id) ? col.bridges.deckAt(cx, cz, undefined, r.id) : null;
            if (mid !== null) while (o >= 0.5 && col.bridges.deckAt(cx + nx * (o + DECK_MARGIN), cz + nz * (o + DECK_MARGIN), undefined, r.id) === null) o -= 0.25;
            if (o < 0.5) return null;
            if (tram) {
              const free = walkerSpot(tram, r, bridge, !!(flags & WAY.ONEWAY), o, cx, cz, nx, nz);
              if (free === null || free > d - 0.4) return null;
              o = free;
            }
            // Ve svahu paprsek od osy zeď mine (ulice na nábřeží leží nad terénem, dům nahoře ve svahu výš než paprsek):
            // kde se zvedá terén, hledá se zeď po povrchu. Chodník se kvůli ní přitáhne nejvýš k hraně vozovky (0,8 m),
            // do vozovky nikdy: když se před zeď nevejde ani tam, úsek nevznikne.
            if (!bridge && Math.abs(ter.heightAt(cx + nx * base, cz + nz * base) - y + 1) > 0.3) {
              const far = this.reach(at, cx, cz, nx, nz, o + 0.4);
              if (far < o + 0.4) {
                o = Math.max(far - 0.4, Math.min(o, base - SIDEWALK_PULL));
                if (o > far - 0.1) return null;
              }
            }
            // Stopa ve vlastní vozovce mostu nebo v sousední obslužné komunikaci se posune ven za obrubník. Na mostě jen
            // s chodníkem v OSM a s deskou až k rameni; co se neposune, vyřízne `laneCuts`.
            if (lanes && (!bridge || walked) && depthIn(lanes.bar, cx + nx * o, cz + nz * o) > LANE_DEPTH) {
              for (let out = o + 0.25; out <= o + LANE_SHIFT; out += 0.25) {
                const x = cx + nx * out, z = cz + nz * out;
                if (depthIn(lanes.bar, x, z) > -0.1 || depthIn(lanes.ai, x, z) > -0.1) continue;
                if (bridge && col.bridges.deckAt(cx + nx * (out + 0.4), cz + nz * (out + 0.4)) === null) break;
                if (col.rayDistance(cx, cz, cx + nx * (out + 0.4), cz + nz * (out + 0.4), y) < out + 0.39) break;
                o = out;
                break;
              }
            }
            const x = cx + nx * o, z = cz + nz * o;
            if (!bridge && ter.isWater(x, z)) return null;
            return o;
          }, 10, tram ? (ax, az, bx, bz) => walkerClear(tram, bridge, ax, az, bx, bz) : undefined);
          for (const run of runs) out.push(mkPath(run, src, bridge, false, side));
        }
      } else {
        const ok = !r.p.some((_, i) => i % 2 === 0 && !bridge && ter.isWater(r.p[i], r.p[i + 1]));
        if (ok) out.push(mkPath(r.id === DECK_WALK ? inwardOnDeck(r.p) : r.p, src, bridge, false));
      }
    } else if (src.area) {
      // procházky po náměstí nebo parku: smyčka přes náhodné body bez zdí mezi nimi
      const a = src.area;
      const b = bboxOf(a.p);
      const loops = a.k === 'park' ? 2 : squareLoops(polyArea(a.p));
      for (let loop = 0; loop < loops; loop++) {
        const pts: [number, number][] = [];
        for (let k = 0; k < 40 && pts.length < 6; k++) {
          const x = b[0] + this.rnd() * (b[2] - b[0]), z = b[1] + this.rnd() * (b[3] - b[1]);
          if (pointInArea(x, z, a) && !this.closed?.(x, z) && !ter.isWater(x, z) && !col.resolve(x, z, 0.6, ter.heightAt(x, z), 1.8).hit &&
            !((this.ctx.world.tramClear?.railDistance(x, z) ?? Infinity) < WALKER_GAUGE)) pts.push([x, z]);
        }
        if (pts.length < 3) continue;
        const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
        pts.sort((p, q) => Math.atan2(p[1] - cz, p[0] - cx) - Math.atan2(q[1] - cz, q[0] - cx));
        const kept: number[] = [];
        for (const p of pts) {
          if (kept.length) {
            const lx = kept[kept.length - 2], lz = kept[kept.length - 1];
            const d = Math.hypot(p[0] - lx, p[1] - lz);
            if (col.rayDistance(lx, lz, p[0], p[1], ter.heightAt(lx, lz) + 1) < d - 0.1) continue;
          }
          kept.push(p[0], p[1]);
        }
        if (kept.length < 6) continue;
        const d = Math.hypot(kept[0] - kept[kept.length - 2], kept[1] - kept[kept.length - 1]);
        if (col.rayDistance(kept[kept.length - 2], kept[kept.length - 1], kept[0], kept[1], ter.heightAt(kept[0], kept[1]) + 1) >= d - 0.1) {
          kept.push(kept[0], kept[1]);
          out.push(mkPath(kept, src, false, true));
        } else out.push(mkPath(kept, src, false, false));
      }
    }
    // vozovky aut a tramvajové koleje se smí přejít jen po přechodu: trasy se na nich přeruší
    const minLen = r && isBuildingPassage(r) ? 2 : 8;
    const cut: PedPath[] = [];
    for (const p of out) {
      const cuts = this.blockCuts(p, r?.id ?? -1);
      if (this.closed) this.closedCuts(p, this.closed, cuts);
      for (const step of SIDE_STEPS) if (step.id === r?.id && step.side === p.side) this.closedCuts(p, step.inside, cuts);
      // odvozený chodník ulice pod svahem nebo zdí by lezl do něj: kde je zem vysoko nad ulicí, trasa nevede
      if (r && p.side && !p.bridge) this.closedCuts(p, (x, z) => this.inBank(r.id, x, z), cuts);
      // chodník odvozený od osy silnice by pokračoval i přes plochu světelné křižovatky mezi jízdními pásy
      if (p.side && this.roads) for (let s = 0; s <= p.len; s++) {
        const q = this.sample(p, s);
        if (this.roads.crossings.insideJunction(q.x, q.z)) cuts.push([s - 1, s + 1]);
      }
      const lanes = p.side && r ? this.lanesNear(r, p.bridge) : null;
      if (lanes) this.laneCuts(p, lanes, cuts);
      const runs = cuts.length ? cutPolyline(p.pts, p.cum, cuts, minLen).map((run) => mkPath(run, src, p.bridge, false, p.side)) : [p];
      if (lanes) for (const run of runs) this.curbLimit(run, lanes.ai);
      cut.push(...runs);
    }
    // konce se hlídají až po všech řezech: za zdí nebo nad srázem může skončit kterýkoli zbylý úsek
    out = cut.flatMap((p) => p.side && !p.bridge ? this.trimEnds(p, minLen) : [p]);
    src.paths = out.filter((p) => p.len >= minLen);
    this.built.add(src);
    for (const p of src.paths) {
      for (let i = 0; i + 3 < p.pts.length; i += 2) {
        const x0 = Math.min(p.pts[i], p.pts[i + 2]), x1 = Math.max(p.pts[i], p.pts[i + 2]);
        const z0 = Math.min(p.pts[i + 1], p.pts[i + 3]), z1 = Math.max(p.pts[i + 1], p.pts[i + 3]);
        this.segs.add(src.key, { path: p, i: i / 2 }, x0, z0, x1, z1);
      }
      if (this.roads) this.linkCrossings(p);
    }
    return src.paths;
  }

  /** Way v roads.bin jsou seřazené podle OSM ID; binární hledání se děje jen při jednorázové stavbě trasy. */
  private wayFlags(id: number): number {
    if (!this.roads) return 0;
    const ways = this.roads.graph.d.ways;
    let lo = 0, hi = ways.id.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (ways.id[mid] < id) lo = mid + 1; else hi = mid;
    }
    return ways.id[lo] === id ? ways.flags[lo] : 0;
  }

  /** Výška pod nohama: zblízka v každém snímku, dál a na slabém stroji až po popojití (`groundHolds`). */
  private footY(ped: Ped, x: number, z: number): void {
    const { path } = ped;
    if (mustMeasure(ped, x, z, this.groundFrame, path.bridge, path.src.road?.t === 'steps', groundNear(x, z, this.ctx.camera.position), this.coarseGround)) {
      // navazuje na minulé měření (chodec mezitím nebyl přesazen ani mu výšku nepřepsal nikdo jiný)
      const moved = ped.y === ped.gy ? Math.hypot(x - ped.gx!, z - ped.gz!) : Infinity;
      ped.y = ped.gy = moved < FLOOR_JOIN ? this.sameFloor(ped, x, z, moved) : this.groundY(path, x, z); ped.gx = x; ped.gz = z;
    }
  }

  /**
   * Výška pod jdoucím chodcem. `groundY` volí patro jen podle místa; u schodů, ramp a nábřežních zdí tak vychází střídavě o patro
   * jinde. Chodec zůstává na patře, na kterém jde, a jiné přijme, až když se k tomu svému `FLOOR_KEEP` metrů nedá dostat.
   * `moved` je vzdálenost od minulého měření: na svahu o ni smí být změna větší. Kdo stojí a zem pod ním se změnila (načetla se
   * dlaždice), tu novou přijme hned.
   */
  private sameFloor(ped: Ped, x: number, z: number, moved: number): number {
    const y = this.groundY(ped.path, x, z), step = FLOOR_STEP + moved;
    // stojí a na témže místě je jiná zem než při minulém měření (načetla se dlaždice nebo deska mostu)
    const changed = moved < 1e-3 && y !== ped.seen;
    ped.seen = y;
    // trasa po mostě patro nevolí, `groundY` tam vrací nejvyšší povrch: deska, která se načte nebo uvolní, platí hned
    if (ped.path.bridge || changed || Math.abs(y - ped.y) <= step) { ped.lost = undefined; return y; }
    const own = this.ctx.collision.feetAt(x, z, ped.y + 0.5);
    if (Math.abs(own - ped.y) <= step) { ped.lost = undefined; return own; }
    const from = ped.lost ??= { x, z };
    if ((x - from.x) ** 2 + (z - from.z) ** 2 < FLOOR_KEEP ** 2) return ped.y;
    ped.lost = undefined;
    return y;
  }

  private keptLat(ped: Ped, at: { x: number; z: number }, nx: number, nz: number): number {
    const { path, s, dir } = ped, closures = this.closures.size ? this.closures.version : -1, k = ped.latKept;
    if (k && k.path === path && k.dir === dir && k.closures === closures && Math.abs(s - k.s) <= LAT_REUSE && (this.groundFrame + ped.id) % LAT_REFRESH) return k.lat;
    const lat = this.walkingLat(path, ped.seed, s, at, nx, nz);
    ped.latKept = { path, s, dir, closures, lat };
    return lat;
  }

  /**
   * Leží stopa `lat` od chodníku ulice (hned nebo do 1,4 m před chodcem) znatelně jinde na výšku než trasa? Nízká zídka vedle chodníku
   * paprsek od osy nezastaví a trasa před ní vede správně, jen kraj chůze by vystoupil na korunu.
   */
  private raisedLane(ped: Ped, lat: number): boolean {
    const { path, s, dir } = ped;
    if (Math.abs(lat) < 0.2) return false;
    const k = ped.laneKept;
    if (k && k.path === path && k.dir === dir && k.lat === lat && Math.abs(s - k.s) <= LANE_REUSE && (this.groundFrame + ped.id) % LAT_REFRESH) return k.up;
    let up = false;
    for (let ahead = 0; ahead <= 1.4 && !up; ahead += 0.7) {
      const at = this.sample(path, Math.max(0, Math.min(path.len, s + dir * ahead)));
      const way = this.direction(path, Math.max(0, Math.min(path.len, s + dir * ahead)), at), l = Math.hypot(way.x, way.z) || 1;
      const x = at.x - way.z * dir / l * lat, z = at.z + way.x * dir / l * lat;
      const step = this.groundY(path, x, z) - this.groundY(path, at.x, at.z);
      up = step < -STEP_DOWN || (step > STEP_UP && !path.bridge);
    }
    ped.laneKept = { path, s, dir, lat, up };
    return up;
  }

  /**
   * Leží bod `x, z` o schod vyš nebo níž, než kde chodec teď stojí? Úhyb stranou tam nesmí (hrana zdi nebo desky).
   * Patro se čte jako při chůzi (`sameFloor`): na schodech nebo desce nad jinou zemí rozhoduje, kam sahá ten povrch. Kdo pod
   * sebou žádný povrch svého patra nemá (ostrůvek terénu), porovnává zem pod sebou a v cíli.
   */
  private overEdge(ped: Ped, x: number, z: number): boolean {
    const floor = (px: number, pz: number, ref: number): number => {
      const y = this.groundY(ped.path, px, pz);
      return ped.path.bridge || Math.abs(y - ref) <= EDGE_STEP ? y : this.ctx.collision.feetAt(px, pz, ref + 0.5);
    };
    // Držená výška jen vybírá patro; hrana se měří od povrchu naměřeného pod chodcem.
    const here = floor(ped.x, ped.z, ped.y);
    if (Math.abs(here - ped.y) <= EDGE_STEP) return Math.abs(floor(x, z, here) - here) > EDGE_STEP;
    return Math.abs(this.groundY(ped.path, x, z) - this.groundY(ped.path, ped.x, ped.z)) > EDGE_STEP;
  }

  /** Bod odsunutý od měkkých překážek (průvod, hlouček); `null`, když žádná nezasahuje. */
  private aroundObstacles(ped: Ped, x: number, z: number): { x: number; z: number } | null {
    let out: { x: number; z: number } | null = null;
    for (const obstacle of this.softObstacles) {
      if (Math.abs(obstacle.y - ped.y) > 2.5) continue;
      const q = avoidPoint(out ?? { x, z }, obstacle, 1.0);
      if (q.distance < obstacle.radius + 1.0) out = { x: q.x, z: q.z };
    }
    return out;
  }

  /** Odsunutí od zdí a zábradlí: zblízka v každém snímku, dál až po popojití. */
  private pushedOut(ped: Ped, x: number, z: number): { x: number; z: number } {
    const k = ped.push, held = this.coarseGround || !groundNear(x, z, this.ctx.camera.position);
    if (held && k && (this.groundFrame + ped.id) % PUSH_REFRESH && (x - k.x) ** 2 + (z - k.z) ** 2 <= PUSH_REUSE ** 2) return { x: x + k.dx, z: z + k.dz };
    const r = this.ctx.collision.resolve(x, z, 0.35, ped.y, 1.8);
    ped.push = { x, z, dx: r.x - x, dz: r.z - z };
    return r;
  }

  /** Podrážky na nakresleném povrchu: chodník, přechod i vozovka mají vlastní odstup od země. */
  private groundY(path: PedPath, x: number, z: number): number {
    const terrain = this.ctx.terrain.heightAt(x, z);
    const id = path.src.road?.id, crest = id === CREST_WALK || (id !== undefined && RAMPART_WALKS.has(id));
    // chodník ulice, která na nábřeží leží nad zemí, má výšku té ulice; cesta pod zdí zůstává dole
    const street = id === undefined || path.bridge || crest ? undefined : this.ctx.terrain.streetTop(id, x, z);
    const col = this.ctx.collision;
    if (id !== undefined && QUAY_STEPS.has(id) && col.bridges.jiraskuvStairs) return col.feetAt(x, z, Infinity);
    if (path.bridge || crest || onDeckWalk(id, x)) {
      // Mostní trasa stojí na své desce: nejvyšší povrch může patřit jinému mostu nad ní (Jižní spojka nad Záběhlickou),
      // a dotaz s výškou by na vyvýšeném místě vzal i mezilehlou cizí desku.
      const own = path.bridge && id !== undefined ? col.bridges.deckAt(x, z, undefined, id) : null;
      return own ?? col.feetAt(x, z, Infinity);
    }
    // Na spodní cestě u Masarykova nábřeží leží dlažba vysoko nad vyříznutým terénem; bez ní by chodec stál pod ní.
    // 4,7 + 1,2 nedosáhne na korunu horního chodníku.
    const quay = col.sunkenCrown?.(x, z) && this.ctx.terrain.quayAt(x, z) < 0 ? col.quayCrownAt?.(x, z, 4.7) : undefined;
    const hint = Math.max(terrain, street ?? -Infinity, quay ?? -Infinity) + 0.5, y = col.feetAt(x, z, hint);
    // Konec mostovky zasahuje místy pod svah na břehu a kolize ji vrátí i tehdy, když nad ní leží nakreslená zem
    // (u Čechova mostu po boky): tam se stojí na zemi. Výkop a ústí tunelu zem nad sebou nemají.
    // Dokud kolize drží plochy pro pásy před úpravou (`raisedStale`), nezvedá se nikdo.
    if (col.raisedStale?.(x, z) || col.bridges.deckAt(x, z, undefined, undefined, hint) !== y || (col.trenchFloor?.(x, z) ?? col.portalFloor?.(x, z)) !== undefined) return y;
    const top = col.drawnStreetAt(x, z, hint);
    // Zvednout jen zapadlého: pár centimetrů pod povrchem stál správně a odstup chodníku by ho zvedl nad kresbu, kde chodník není.
    return top > y + BURIED ? Math.max(y, top + col.footLift(x, z, top)) : y;
  }

  /**
   * Úseky trasy (vzdálenosti od začátku), kde by chodec šel po vozovce silnice s provozem (i vlastní silnice,
   * když chodník stlačí budovy do vozovky) nebo po jízdní dráze MHD: body po 1 m blíž ose než
   * poloměr pásu a průsečíky s osou (přejít smí jen po přechodu).
   */
  private blockCuts(p: PedPath, selfId: number): [number, number][] {
    const pts = p.pts, cum = p.cum;
    const b = bboxOf(pts);
    const cx = (b[0] + b[2]) / 2, cz = (b[1] + b[3]) / 2;
    const rad = Math.hypot(b[2] - b[0], b[3] - b[1]) / 2 + 15;
    const blocks: BlockSeg[] = [];
    // Ani nejvzdálenější stopa na široké cestě nesmí zasáhnout do dráhy MHD.
    const extra = p.reach - FOOT_LAT;
    for (const sg of this.tracks.query(cx, cz, rad)) blocks.push(extra ? { ...sg, r: sg.r + extra } : sg);
    if (this.roads) {
      const g = this.roads.graph, d = g.d;
      const edges = g.edgesNear(cx, cz, rad, (e) => (d.ways.flags[d.edges.way[e]] & WAY.AI) !== 0 && (d.edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)) !== 0);
      for (const e of edges) {
        const w = d.edges.way[e];
        if (((d.edges.flags[e] & EDGE.BRIDGE) !== 0) !== p.bridge) continue;
        // chodníky na mostě leží uvnitř šířky mostu
        if (p.bridge && (d.ways.id[w] === selfId || isPalackehoSidewalk(selfId, d.ways.id[w]))) continue;
        const r = d.ways.w[w] / 2 + ROAD_MARGIN + extra;
        const other = d.ways.id[w] !== selfId;
        g.forEachSeg(e, (ax, az, bx, bz) => blocks.push({ ax, az, bx, bz, r, other }));
      }
    }
    // chodník bez značky v OSM je jen odhad: neplatí, když je na jeho vnější straně hned další vozovka
    const guess = p.side !== 0 && !p.bridge && !(this.wayFlags(selfId) & (p.side === 1 ? WAY.SIDEWALK_R : WAY.SIDEWALK_L));
    const cuts: [number, number][] = [];
    if (!blocks.length) return cuts;
    const n = pts.length / 2;
    for (const k of blocks) {
      if (guess && k.other) this.medianCuts(p, k, cuts);
      if (Math.max(k.ax, k.bx) < b[0] - k.r || Math.min(k.ax, k.bx) > b[2] + k.r || Math.max(k.az, k.bz) < b[1] - k.r || Math.min(k.az, k.bz) > b[3] + k.r) continue;
      const ex = k.bx - k.ax, ez = k.bz - k.az;
      const el2 = ex * ex + ez * ez;
      if (el2 < 1e-6) continue;
      const el = Math.sqrt(el2);
      const kx0 = Math.min(k.ax, k.bx) - k.r, kx1 = Math.max(k.ax, k.bx) + k.r, kz0 = Math.min(k.az, k.bz) - k.r, kz1 = Math.max(k.az, k.bz) + k.r;
      for (let i = 0; i + 1 < n; i++) {
        const px = pts[i * 2], pz = pts[i * 2 + 1];
        const sx = pts[i * 2 + 2] - px, sz = pts[i * 2 + 3] - pz;
        // úsek trasy mimo obdélník pásu přeskočit
        if (Math.max(px, px + sx) < kx0 || Math.min(px, px + sx) > kx1 || Math.max(pz, pz + sz) < kz0 || Math.min(pz, pz + sz) > kz1) continue;
        const sl = Math.hypot(sx, sz);
        // body úseku trasy po ≤ 1 m: blíž ose než poloměr pásu
        const steps = Math.max(1, Math.ceil(sl));
        for (let j = 0; j <= steps; j++) {
          if (j === steps && i + 2 < n) break; // koncový bod je začátkem dalšího úseku
          const f = j / steps;
          const qx = px + sx * f, qz = pz + sz * f;
          if (Math.abs(qx - (k.ax + k.bx) / 2) > el / 2 + k.r || Math.abs(qz - (k.az + k.bz) / 2) > el / 2 + k.r) continue;
          const t = Math.max(0, Math.min(1, ((qx - k.ax) * ex + (qz - k.az) * ez) / el2));
          if (Math.hypot(k.ax + ex * t - qx, k.az + ez * t - qz) < k.r) { const s = cum[i] + sl * f; cuts.push([s - 1.5, s + 1.5]); }
        }
        // úsek trasy křižuje osu
        const den = sx * ez - sz * ex;
        if (Math.abs(den) < 1e-9) continue;
        const qx = k.ax - px, qz = k.az - pz;
        const tp = (qx * ez - qz * ex) / den, tq = (qx * sz - qz * sx) / den;
        if (tp < 0 || tp > 1 || tq < 0 || tq > 1) continue;
        const sin = Math.abs(den) / (sl * el);
        const s = cum[i] + tp * sl;
        const h = (k.r + 0.3) / Math.max(0.3, sin);
        cuts.push([s - h, s + h]);
      }
    }
    return cuts;
  }

  /**
   * Vozovky v okolí ulice jako úseky [obdélník x0, x1, z0, z1, ax, az, směr x, z, poloviční šířka]: `ai` s provozem, `bar` kde odvozený chodník
   * nesmí vést ani po délce (na mostě vlastní i sousední mostní vozovky, na zemi sousední obslužné komunikace).
   */
  private lanesNear(r: RoadRec, bridge: boolean): Lanes | null {
    const kept = this.lanes.get(r);
    if (kept !== undefined || !this.roads) return kept ?? null;
    const g = this.roads.graph, d = g.d, b = bboxOf(r.p), lanes: Lanes = { ai: [], bar: [] };
    const cx = (b[0] + b[2]) / 2, cz = (b[1] + b[3]) / 2, rad = Math.hypot(b[2] - b[0], b[3] - b[1]) / 2 + LANE_REACH;
    for (const e of g.edgesNear(cx, cz, rad, (e) => (d.edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)) !== 0 && !d.tunnels?.has(e))) {
      const w = d.edges.way[e];
      if (((d.edges.flags[e] & EDGE.BRIDGE) !== 0) !== bridge || d.ways.cls[w] === LIVING_STREET || isPalackehoSidewalk(r.id, d.ways.id[w])) continue;
      const ai = (d.ways.flags[w] & WAY.AI) !== 0, bar = bridge || (!ai && d.ways.id[w] !== r.id);
      if (!ai && !bar) continue;
      g.forEachSeg(e, (ax, az, bx, bz) => {
        // obdélník, mimo který je obrubník dál než FOOT_LAT a úsek se neměří
        const h = d.ways.w[w] / 2, m = h + 1, x0 = Math.min(ax, bx) - m, x1 = Math.max(ax, bx) + m, z0 = Math.min(az, bz) - m, z1 = Math.max(az, bz) + m;
        if (x1 < b[0] - LANE_REACH || x0 > b[2] + LANE_REACH || z1 < b[1] - LANE_REACH || z0 > b[3] + LANE_REACH) return;
        if (ai) lanes.ai.push(x0, x1, z0, z1, ax, az, bx - ax, bz - az, h);
        if (bar) lanes.bar.push(x0, x1, z0, z1, ax, az, bx - ax, bz - az, h);
      });
    }
    this.lanes.set(r, lanes);
    return lanes;
  }

  /** Úseky, kde trasa i po posunu vede vozovkou po délce. Krátké zůstanou: vjezd se přechází. */
  private laneCuts(p: PedPath, lanes: Lanes, cuts: [number, number][]): void {
    if (!lanes.bar.length) return;
    const least = p.bridge ? 2 : LANE_RUN;
    for (let s = 0, from = -1; ; s += 1) {
      const end = s > p.len, q = end ? null : this.sample(p, s);
      const inside = !!q && depthIn(lanes.bar, q.x, q.z) > LANE_DEPTH;
      if (inside && from < 0) from = s;
      if (!inside && from >= 0) { if (s - from >= least) cuts.push([from - 0.5, s - 0.5]); from = -1; }
      if (end) break;
    }
  }

  /** Jedno číslo na trasu: jak daleko od ní je nejbližší obrubník vozovky s provozem. */
  private curbLimit(p: PedPath, ai: number[]): void {
    if (!ai.length) return;
    let room = Infinity;
    for (let s = 0; s <= p.len; s += 2) {
      const q = this.sample(p, s), depth = depthIn(ai, q.x, q.z);
      if (depth <= LANE_DEPTH) room = Math.min(room, Math.max(0, -depth));
    }
    if (room < FOOT_LAT) p.curb = room;
  }

  private inBank(id: number, x: number, z: number): boolean {
    const street = this.ctx.terrain.streetTop?.(id, x, z);
    return street !== undefined && this.ctx.terrain.heightAt(x, z) - street > BANK_HEIGHT;
  }

  /**
   * Konec odvozeného chodníku za zdí nebo pod srázem: chodec se o ně zarazí a na konci trasy nemá kam couvnout, takže tam
   * zůstane stát. Trasa se o takový kraj zkrátí.
   */
  private trimEnds(p: PedPath, minLen: number): PedPath[] {
    const col = this.ctx.collision;
    // od konce dovnitř po krocích, dokud 3 m za posledním špatným krokem není další; vrací, o kolik trasu zkrátit
    const bad = (end: number, dir: number): number => {
      let a = this.sample(p, end), ay = this.groundY(p, a.x, a.z), cut = 0;
      for (let d = END_STEP; d <= Math.min(cut + END_CHECK, p.len); d += END_STEP) {
        const b = this.sample(p, end + dir * d), by = this.groundY(p, b.x, b.z), y = Math.min(ay, by) + 0.6;
        // bez zásahu vrací paprsek přesně svou délku, i zeď těsně před koncem kroku se tak počítá
        if (Math.abs(by - ay) > EDGE_STEP || col.rayDistance(a.x, a.z, b.x, b.z, y, true, y) < Math.hypot(b.x - a.x, b.z - a.z) - 1e-6) cut = d;
        a = b; ay = by;
      }
      return cut;
    };
    const from = bad(0, 1), to = p.len - bad(p.len, -1);
    if (!from && to === p.len) return [p];
    return cutPolyline(p.pts, p.cum, [[-1, from], [to, p.len + 1]], minLen).map((run) => ({ ...mkPath(run, p.src, false, false, p.side), curb: p.curb }));
  }

  /** úseky trasy uvnitř uzavřené plochy (vzorky po ≤ 1 m) */
  private closedCuts(p: PedPath, closed: (x: number, z: number) => boolean, cuts: [number, number][]): void {
    const { pts, cum } = p;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const len = cum[i / 2 + 1] - cum[i / 2], n = Math.max(1, Math.ceil(len));
      for (let k = 0; k <= n; k++) {
        const f = k / n;
        if (!closed(pts[i] + (pts[i + 2] - pts[i]) * f, pts[i + 1] + (pts[i + 3] - pts[i + 1]) * f)) continue;
        const s = cum[i / 2] + len * f;
        cuts.push([s - 0.8, s + 0.8]);
      }
    }
  }

  /** Úseky odhadnutého chodníku, které mají na vnější straně (od své silnice) do `MEDIAN` m vozovku `k`. */
  private medianCuts(p: PedPath, k: BlockSeg, cuts: [number, number][]): void {
    const { pts, cum } = p, reach = k.r + MEDIAN, ex = k.bx - k.ax, ez = k.bz - k.az, el2 = ex * ex + ez * ez;
    if (el2 < 1e-6) return;
    const x0 = Math.min(k.ax, k.bx) - reach, x1 = Math.max(k.ax, k.bx) + reach, z0 = Math.min(k.az, k.bz) - reach, z1 = Math.max(k.az, k.bz) + reach;
    for (let i = 0; i + 1 < cum.length; i++) {
      const px = pts[i * 2], pz = pts[i * 2 + 1], sx = pts[i * 2 + 2] - px, sz = pts[i * 2 + 3] - pz, sl = Math.hypot(sx, sz);
      if (sl < 1e-6 || Math.max(px, px + sx) < x0 || Math.min(px, px + sx) > x1 || Math.max(pz, pz + sz) < z0 || Math.min(pz, pz + sz) > z1) continue;
      const nx = (-sz / sl) * p.side, nz = (sx / sl) * p.side, steps = Math.max(1, Math.ceil(sl));
      for (let j = 0; j <= steps; j++) {
        const f = j / steps, qx = px + sx * f, qz = pz + sz * f;
        const t = Math.max(0, Math.min(1, ((qx - k.ax) * ex + (qz - k.az) * ez) / el2)), dx = k.ax + ex * t - qx, dz = k.az + ez * t - qz, dist = Math.hypot(dx, dz);
        if (dist < reach && dx * nx + dz * nz > 0.7 * dist) { const s = cum[i] + sl * f; cuts.push([s - 1, s + 1]); }
      }
    }
  }

  /** přechody, jejichž konec leží u trasy (i uprostřed dlouhé trasy: bod přechodu je průmět na úsek) */
  private linkCrossings(p: PedPath): void {
    const idx = this.roads!.crossings;
    const b = bboxOf(p.pts);
    const near = idx.near((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, Math.max(b[2] - b[0], b[3] - b[1]) / 2 + 30, this.tmpNear);
    for (const c of near) {
      for (const k of [0, 1] as const) {
        const e = idx.end(c, k, this.tmpEnd);
        if (e.x < b[0] - LINK_DIST || e.x > b[2] + LINK_DIST || e.z < b[1] - LINK_DIST || e.z > b[3] + LINK_DIST) continue;
        const pr = projectOnPolyline(p.pts, p.cum, e.x, e.z);
        if (pr.d < LINK_DIST) p.xs.push({ c, k, s: pr.s });
      }
    }
    near.length = 0;
    p.xs.sort((a, q) => a.s - q.s);
  }

  /**
   * Stojí mezi body zeď nebo zábradlí? Po přechodu a k němu jdou chodci bez kolizí. Paprsek jde po půlmetrech nad
   * povrchem, po kterém se půjde: jediný paprsek s prokládanou výškou by na výškovém skoku zábradlí podlezl. Ptá se až
   * za chůze, takže nezáleží na pořadí, v jakém se načetly dlaždice a postavily trasy.
   */
  private walled(path: PedPath, ax: number, az: number, bx: number, bz: number): boolean {
    const d = Math.hypot(bx - ax, bz - az);
    if (d <= 0.05) return false;
    const n = Math.ceil(d / 0.5);
    let px = ax, pz = az, py = this.groundY(path, ax, az) + 0.6;
    for (let i = 1; i <= n; i++) {
      const x = ax + (bx - ax) * (i / n), z = az + (bz - az) * (i / n), y = this.groundY(path, x, z) + 0.6;
      if (this.wallStep(px, pz, py, x, z, y)) return true;
      px = x; pz = z; py = y;
    }
    return false;
  }

  /** brání překážka kroku z (px, pz) ve výšce py do (x, z) ve výšce y? */
  private wallStep(px: number, pz: number, py: number, x: number, z: number, y: number): boolean {
    const open = Math.hypot(x - px, z - pz) - 1e-6, hit = (from: number, to: number) => this.ctx.collision.rayDistance(px, pz, x, z, from, true, to) < open;
    // na schodu i vodorovně v obou výškách: zábradlí na jeho hraně šikmý paprsek podleze
    return hit(py, y) || (Math.abs(y - py) > 0.3 && (hit(py, py) || hit(y, y)));
  }

  /** nejdál od bodu osy (cx, cz) ve směru (nx, nz), nejvýš `to`, kam se od osy dojde bez zdi (m) */
  private reach(path: PedPath, cx: number, cz: number, nx: number, nz: number, to: number): number {
    // Bez zdi nebo zábradlí napříč úsečkou (v půdorysu) není co najít; jen jinak se jde po povrchu. Vzorky výšek by minuly
    // úzký vyvýšený pás. Nevadí jen líc terasy: povrch hned za zdí sahá k jejímu vršku, nebo zeď stojí na úrovni ulice a povrch
    // u vršku je do 1,1 m za ní (koruna). Zeď na vyvýšeném povrchu, za kterou povrch stoupá až dál, lícem není.
    const ex = nx * to, ez = nz * to, ground = (d: number) => this.groundY(path, cx + nx * d, cz + nz * d), crosses = (w: Seg) => {
      const sx = w.bx - w.ax, sz = w.bz - w.az, den = ex * sz - ez * sx;
      if (Math.abs(den) < 1e-6) return false;
      const u = ((w.ax - cx) * sz - (w.az - cz) * sx) / den, v = ((w.ax - cx) * ez - (w.az - cz) * ex) / den;
      if (u < 0 || u > 1 || v < 0 || v > 1) return false;
      const top = w.top + ((w.topB ?? w.top) - w.top) * v;
      // líc terasy jen tehdy, když na terase leží i sám chodník (za korunou může povrch zase klesnout)
      return top > ground(to - 0.4) + 0.3 || top > ground(u * to + 0.2) + 0.3 && (ground(u * to - 0.2) > ground(0) + 0.3 || top > ground(u * to + 1.1) + 0.3);
    };
    if (!this.ctx.collision.vehicleSegmentsNear(cx + ex / 2, cz + ez / 2, to / 2, -1e4, 2e4).some(crosses)) return to;
    const at = (d: number) => ({ d, x: cx + nx * d, z: cz + nz * d, y: this.groundY(path, cx + nx * d, cz + nz * d) + 0.6 });
    // po povrchu: paprsek přímo z osy by zeď nad zlomem svahu podlezl
    let p = at(0);
    while (p.d < to) {
      const q = at(Math.min(p.d + 0.5, to));
      if (this.wallStep(p.x, p.z, p.y, q.x, q.z, q.y)) break;
      p = q;
    }
    return p.d;
  }

  /**
   * nejbližší bod živé trasy u bodu (x, z) do LINK_DIST, jinou než `avoid` v okolí avoidS; zdroje okolo postaví.
   * S `open` jen bod, ze kterého je k (x, z) volno: když brání překážka u nejbližšího, zkusí se body téže trasy vedle.
   */
  private linkAt(x: number, z: number, avoid: PedPath, avoidS: number, open = false): { path: PedPath; s: number; x: number; z: number } | null {
    for (let attempt = 0; attempt < 2; attempt++) {
      let best: { path: PedPath; s: number; x: number; z: number } | null = null, bd = LINK_DIST;
      for (const sg of this.segs.query(x, z, LINK_DIST)) {
        const p = sg.path;
        if (p.dead || p.src.removed) continue;
        const ax = p.pts[sg.i * 2], az = p.pts[sg.i * 2 + 1], bx = p.pts[sg.i * 2 + 2], bz = p.pts[sg.i * 2 + 3];
        const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
        const qx = ax + dx * t, qz = az + dz * t;
        const d = Math.hypot(qx - x, qz - z);
        const s = p.cum[sg.i] + t * Math.sqrt(l2);
        if (p === avoid && Math.abs(s - avoidS) < 6) continue;
        if (d >= bd) continue;
        if (!open) { bd = d; best = { path: p, s, x: qx, z: qz }; continue; }
        for (const off of LINK_SHIFTS) {
          if (s + off < 0 || s + off > p.len) continue;
          const q = off ? this.sample(p, s + off) : { x: qx, z: qz }, dq = Math.hypot(q.x - x, q.z - z);
          if (dq >= bd || this.walled(p, q.x, q.z, x, z)) continue;
          bd = dq; best = { path: p, s: s + off, x: q.x, z: q.z };
          break;
        }
      }
      if (best || attempt) return best;
      let builtAny = false;
      for (const src of this.sources.query(x, z, LINK_DIST + 2)) if (!src.paths) { this.build(src); builtAny = true; }
      if (!builtAny) return null;
    }
    return null;
  }

  private sample(path: PedPath, s: number): { x: number; z: number; ax: number; az: number; bx: number; bz: number } {
    const cum = path.cum;
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
    const t = (s - cum[lo]) / ((cum[hi] - cum[lo]) || 1);
    const p = path.pts;
    const ax = p[lo * 2], az = p[lo * 2 + 1], bx = p[hi * 2], bz = p[hi * 2 + 1];
    return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, ax, az, bx, bz };
  }

  /** Směr trasy (nenormovaný); kolem lomu se plynule natáčí, aby chodec vedle osy v rohu neposkočil. */
  private direction(path: PedPath, s: number, at: { ax: number; az: number; bx: number; bz: number }): { x: number; z: number } {
    const { cum, pts } = path, n = cum.length - 1;
    const len = Math.hypot(at.bx - at.ax, at.bz - at.az) || 1, x = (at.bx - at.ax) / len, z = (at.bz - at.az) / len;
    let hi = 1;
    while (hi < n && cum[hi] <= s) hi++;
    const own = cum[hi] - cum[hi - 1], first = s - cum[hi - 1] < own / 2;
    let o = first ? hi - 1 : hi + 1;
    if (o < 1 || o > n) { if (!path.loop || n < 3) return { x, z }; o = o < 1 ? n : 1; }
    const other = cum[o] - cum[o - 1], reach = Math.min(CORNER, own / 2, other / 2);
    const k = reach > 0 ? 0.5 * (1 - (first ? s - cum[hi - 1] : cum[hi] - s) / reach) : 0;
    if (k <= 0) return { x, z };
    const ux = (pts[o * 2] - pts[o * 2 - 2]) / other, uz = (pts[o * 2 + 1] - pts[o * 2 - 1]) / other;
    // obrat zpět po téže čáře nemá mezisměr
    return x * ux + z * uz < -0.9 ? { x, z } : { x: x + (ux - x) * k, z: z + (uz - z) * k };
  }

  /** Stálá stopa jednotlivce. Před koncem trasy a u přechodu se vrací k běžné stopě. */
  private walkingLat(path: PedPath, seed: number, s: number, at: { x: number; z: number }, nx: number, nz: number): number {
    const base = squareSlot(seed).lat;
    const edge = path.reach;
    if (edge <= PAIR_LAT || (this.closures.size && this.shutOf(path).near)) return base;
    let room = path.loop ? Infinity : Math.min(s, path.len - s);
    for (const link of path.xs) room = Math.min(room, Math.abs(s - link.s));
    const t = Math.min(1, room / 9);
    const spread = (Math.imul(seed, 0x85ebca6b) >>> 0) / 0x100000000;
    let lat = base + (edge - base) * spread * t * t * (3 - 2 * t);
    for (const bend of path.bends) {
      const d = Math.abs(s - bend);
      const distance = path.loop ? Math.min(d, path.len - d) : d;
      if (distance >= 12 + CORNER) continue;
      const u = Math.max(0, (distance - CORNER) / 12);
      lat = Math.min(lat, 0.4 + (edge - 0.4) * u * u * (3 - 2 * u));
    }
    if (lat <= PAIR_LAT) return lat;
    const x = at.x + nx * lat, z = at.z + nz * lat;
    if (path.src.area && !pointInArea(x, z, path.src.area)) return base;
    const y = this.groundY(path, at.x, at.z);
    const clear = this.ctx.collision.rayDistance(at.x, at.z, x + nx * 0.4, z + nz * 0.4, y + 0.8);
    return Math.max(0, Math.min(lat, clear - 0.4));
  }

  /** Choose the direction along this sidewalk that approaches the travel destination. */
  private travelDirection(path: PedPath, s: number, goal: { x: number; z: number }): number {
    const projection = projectOnPolyline(path.pts, path.cum, goal.x, goal.z);
    if (projection.d < 90) return projection.s >= s ? 1 : -1;
    const end = path.pts.length - 2;
    const d0 = Math.hypot(path.pts[0] - goal.x, path.pts[1] - goal.z);
    const d1 = Math.hypot(path.pts[end] - goal.x, path.pts[end + 1] - goal.z);
    return d1 <= d0 ? 1 : -1;
  }

  private dogWalks?: DogWalks;

  /** po změně počasí převlékne chodce mimo záběr, po skoku v čase všechny; tělo, trasa i počet zůstávají */
  private redress(): void {
    const w = this.dress!, unseen = outOfView(this.ctx.camera);
    for (const q of this.peds) {
      // koho déšť zastihne v záběru bez deštníku a střecha poblízku není (rainCover.ts), ten si v Ultra přetáhne kapuci, výjimečně vytáhne skládací deštník, jinak přidá do kroku; jinou bundu si vezme až mimo záběr
      const exposed = this.rain > WET && ultraPeople() && !q.umbrella && !q.under && !q.cover && !q.fall && !q.look.wear?.costume && q.occasion !== 'run' && needsRedress(q.worn, w) && !unseen(q.x, q.y, q.z);
      if (exposed && (q.look.wear?.head === 'cap' || !COVERS_HAIR.has(q.look.wear?.head ?? 'beanie'))) {
        // kapuci si přetáhne každý po chvíli; koho kamera vidí zblízka, až kousek poodejde, podrobná postava by se před očima přestavěla
        const hood = raiseHood(q.look);
        if (hood) { if (!(q.draw && q.draw.id >= 0 && this.view.people.detailed(q.draw.id)) && this.rnd() < 0.35) q.look = hood; }
        else if (q.coverCheck !== undefined && !q.luggage && packsUmbrella(q.seed) && BODIES[q.look.body].kind !== 'child') q.umbrella = true;
      }
      if (!needsRedress(q.worn, w) || q.missionHold || q.favourStep !== undefined || q.fall || !(w.jumped || unseen(q.x, q.y, q.z))) continue;
      q.look = distinguishNeighbours(generatePerson(q.seed, { ...w, umbrella: q.umbrella || !!q.under }, undefined, q.origin, q.occasion), q.x, q.z, this.peds.filter((o) => o !== q));
      q.worn = wornFor(w);
    }
  }

  private emptyBatches = 0;
  private lastFootPosition?: { x: number; z: number };
  private bridgeDirection?: BridgeDirection;

  /** Před prvním pohledem na nové místo stavíme cesty a malé skupiny v různých snímcích. */
  prepareArrival(): boolean {
    if (!this.dress) return false;
    if (this.rebuildQueue.length) { this.rebuildStep(); return false; }
    if (this.pending.length) { this.prebuild(); return false; }
    const at = this.ctx.viewCenter ?? this.ctx.player.pos;
    // přesun jinam uprostřed přípravy: stará dávka patří k opuštěnému místu
    if (this.unwritten !== null && Math.hypot(at.x - this.unwrittenAt.x, at.z - this.unwrittenAt.z) > 100) this.unwritten = null;
    if (this.unwritten !== null) return this.writeArrivals();
    // Místa v rozpočtu patří výpravám v cíli, ne těm, které zůstaly v původní čtvrti.
    this.tours.update(this.ctx, this.density > 0 ? this.dress : null, this.rain, this.closures);
    const before = this.pedSerial;
    const target = this.spawnTick(true);
    this.timer = 1.5;
    this.emptyBatches = this.pending.length || this.pedSerial !== before ? 0 : this.emptyBatches + 1;
    const done = !(this.pending.length || (this.peds.length < target && this.emptyBatches < 4));
    if (done) this.emptyBatches = 0;
    // Odchod starých a příchod nových může dát stejný počet. Sledujeme proto přidělená čísla.
    if (this.pedSerial === before) return done;
    this.unwritten = done;
    this.unwrittenAt = { x: at.x, z: at.z };
    return this.writeArrivals();
  }

  /** dávka příchozích čeká na zápis; hodnota = po něm je příprava hotová */
  private unwritten: boolean | null = null;
  private unwrittenAt = { x: 0, z: 0 };
  private readonly readied = new WeakSet<PersonAppearance>();

  /**
   * Nové podoby (účesy) staví vykreslovač po jednotkách ms; celá dávka najednou dělala po kliknutí na Hrát dlouhé snímky.
   * Proto po snímcích a lidé se zapíšou naráz, až je mají všichni.
   */
  private writeArrivals(): boolean {
    const t0 = performance.now();
    for (const list of [this.peds, this.tours.visible]) {
      for (const p of list) {
        if ((p.draw && p.draw.id >= 0) || this.readied.has(p.look)) continue;
        if (performance.now() - t0 >= RB_BUILD_MS) return false;
        this.view.people.prepareLook(p.look);
        this.readied.add(p.look);
      }
    }
    this.view.write(this.peds, this.rain > 0.15, 0, this.ctx.camera.position, this.tours.visible);
    const done = this.unwritten!;
    this.unwritten = null;
    return done;
  }

  private spawnTick(arriving = false): number {
    this.dogWalks ??= new DogWalks(this.ctx.world.manifest);
    for (const owner of this.peds) this.dogWalks.steer(owner);
    const { player, time } = this.ctx;
    const p = this.ctx.viewCenter ?? player.pos;
    const occ = this.occupied, unseen = outOfView(this.ctx.camera);
    const riding = player.mode === 'transit' && !arriving;
    const last = this.lastFootPosition;
    if (arriving || !this.ctx.outdoors || player.mode !== 'foot' || this.ctx.viewCenter) {
      this.lastFootPosition = undefined;
      this.bridgeDirection = undefined;
    } else if (!last || Math.hypot(p.x - last.x, p.z - last.z) > 25) {
      this.lastFootPosition = { x: p.x, z: p.z };
      this.bridgeDirection = undefined;
    } else {
      const advance = bridgeDistance(last, p, 1);
      if (Math.abs(advance) >= 1.2) {
        this.lastFootPosition = { x: p.x, z: p.z };
        this.bridgeDirection = advance < 0 ? -1 : 1;
      }
    }
    this.retainPeds((q) => {
      if (q.missionHold) return true;
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      // Procházku ukončí až celý pár mimo dohled, nikdy uprostřed přechodu.
      if (q.dog && q.dog.walkLeft <= 0 && !q.xing && d > 65) return false;
      // z uzavírky mezi zdmi, odkud není kam ustoupit, se odchází po trase a zmizí se jen mimo záběr
      // (soupeř z rvačky ne: hráč by se bil s někým, kdo už není)
      if (this.closures.size && q !== this.fight?.target && !q.xing && !q.aside && !this.closures.open(q.x, q.z, q.path.bridge) && unseen(q.x, q.y, q.z)) return false;
      // Během jízdy uvolnit místa pro příští zastávku, dokud jsou vzdálení lidé mimo záběr.
      if (riding && d > 155 && !q.xing && unseen(q.x, q.y, q.z)) return false;
      return d < 230 && !(occ && d > 40 && occ(q.x, q.z));
    });
    const near = this.sources.query(p.x, p.z, 200);
    if (!near.length) return 0;
    // trasy nepostavených zdrojů se stavějí po snímcích (prebuild), nejbližší první
    this.pending = near.filter((s) => !s.paths).sort((a, b) => this.srcDist(b, p.x, p.z) - this.srcDist(a, p.x, p.z));
    if (arriving && this.pending.length) return 0;
    let wsum = 0;
    for (const s of near) wsum += s.weight;
    const local = (wsum / 140) * (inHistoricCore(p.x, p.z) ? 1 : 0.75);
    const hour = time.hours;
    const today = time.today;
    const holiday = publicHoliday(today), dayOff = holiday || today.wd === 0 || today.wd === 6;
    const density = this.density * crowdTimeMultiplier(p.x, p.z, hour, today.wd, holiday);
    const want = Math.min(this.densityLimit, pedTarget(Pedestrians.MAX * density, hour, this.weatherFactor, local));
    const total = pedestriansWith(this.standing?.(p.x, p.z) ?? 0, want, this.densityLimit);
    const target = Math.max(0, total - this.tours.visible.length - this.reserved);
    // nad cíl: odebrat vzdálené (plynulé řídnutí v noci a v dešti); ne uprostřed přechodu
    if (this.peds.length > target + 4) {
      const drop = new Set(densityCullCandidates(this.peds, p, Math.min(6, this.peds.length - target)));
      this.retainPeds((q) => !drop.has(q));
    }
    const visitorPolicy = !riding && this.ctx.settings.quality !== 'low' && !this.closures.size;
    const direction = this.bridgeDirection;
    const demand = visitorPolicy ? visitorDemand(today.m, hour, this.density, this.rain) : 0;
    const approach = demand && direction
      ? bridgeApproach(p, direction) : null;
    const bridgeTarget = Math.min(target, Math.round(demand *
      (approach?.outgoing ? 1 - approach.progress : 1)));
    const visitors = visitorSection(p.x, p.z) ? bridgeTarget : 0;
    const summer = peakSeason(today.m);
    const name = 'Karlův most';
    const nearPlayer = (q: { x: number; z: number }) => (q.x - p.x) ** 2 + (q.z - p.z) ** 2 <= 100 ** 2;
    let bridgeNearby = approach?.outgoing
      ? this.peds.filter(q => q.path.bridge && q.path.src.road?.name === name && nearPlayer(q)).length : 0;
    let missing = visitors ? visitors - this.peds.filter(nearPlayer).length : 0;
    // Počet lidí ve dvacetimetrových úsecích podél osy mostu.
    const band = (q: { x: number; z: number }) => Math.floor(((q.x - p.x) * 0.98 + (q.z - p.z) * 0.2) / 20);
    const counts = new Map<number, number>();
    const slots: { path: PedPath; start: number; step: number; index: number }[] = [];
    const route = (src: Source) => src.road?.name ?? src.area?.name;
    const bridgePath = (src: Source) => !!src.road?.bridge && route(src) === name;
    const onApproach = (src: Source) => {
      const street = route(src);
      return bridgePath(src) || !!approach?.outgoing &&
        (street === 'Mostecká' || street === 'Karlova' || street === 'Křižovnické náměstí' || street === 'Malostranské náměstí');
    };
    const hidden = (x: number, y: number, z: number) => {
      if (unseen(x, y, z)) return true;
      const camera = this.ctx.camera.position;
      const d = Math.hypot(camera.x - x, camera.z - z);
      return d >= 70 && [0.35, 1.7].every(h =>
        this.ctx.collision.rayDistance(camera.x, camera.z, x, z, camera.y, true, y + h) < d - 2);
    };
    const bandLimit = Math.max(4, Math.floor(target / 12));
    // Při chůzi po mostě připravujeme protijdoucí už za okrajem blízkého okolí.
    // Než k nim hráč dojde, stihnou se přiblížit i od brány.
    const stream = visitors && direction && !approach
      ? (q: { x: number; z: number }) => {
        const ahead = bridgeDistance(p, q, direction);
        return ahead >= 100 && ahead < 180;
      } : undefined;
    let supplying = false;
    if (approach) {
      for (const q of this.peds) {
        if (!onApproach(q.path.src)) continue;
        const index = approach.band(q);
        if (index >= 0) counts.set(index, (counts.get(index) ?? 0) + 1);
      }
      for (const src of near) {
        if (!onApproach(src)) continue;
        for (const path of src.paths ?? []) {
          const n = Math.ceil(path.len / 6), step = path.len / n;
          for (let i = 0; i < n; i++) {
            const pt = this.sample(path, (i + 0.5) * step), index = approach.band(pt);
            if (index < 0 || (counts.get(index) ?? 0) >= bandLimit || !hidden(pt.x, this.groundY(path, pt.x, pt.z), pt.z)) continue;
            slots.push({ path, start: i * step, step, index });
          }
        }
      }
      const bands = new Set(slots.map(slot => slot.index));
      missing = [...bands].reduce((n, index) => n + bandLimit - (counts.get(index) ?? 0), 0);
    } else if (visitors && (stream || missing > 0 || (summer && missing > -Math.ceil(visitors / 10)))) {
      for (const q of this.peds) if (q.path.src.road?.name === name) counts.set(band(q), (counts.get(band(q)) ?? 0) + 1);
      const incoming: typeof slots = [];
      for (const src of near) {
        if (!src.road?.bridge || src.road.name !== name || !src.paths) continue;
        for (const path of src.paths) {
          const n = Math.ceil(path.len / 5), step = path.len / n;
          for (let i = 0; i < n; i++) {
            const pt = this.sample(path, (i + 0.5) * step);
            if (stream?.(pt) && (counts.get(band(pt)) ?? 0) < bandLimit) {
              incoming.push({ path, start: i * step, step, index: band(pt) });
              continue;
            }
            if (!nearPlayer(pt) || !visitorSection(pt.x, pt.z)) continue;
            const index = band(pt);
            // I při splnění součtu mohou lidé z některého úseku odejít. Doplňujeme jen mimo dohled.
            if (missing <= 0 && (!summer || missing <= -Math.ceil(visitors / 10) || (counts.get(index) ?? 0) >= Math.ceil(visitors / 20) + 1 ||
                !unseen(pt.x, this.groundY(path, pt.x, pt.z), pt.z))) continue;
            slots.push({ path, start: i * step, step, index });
          }
        }
      }
      if (incoming.length) {
        slots.length = 0;
        slots.push(...incoming);
        supplying = true;
        missing = 5;
      }
    }
    if (slots.length) {
      if (missing <= 0) missing = 1;
      // Při chůzi uvolníme několik míst daleko za hráčem. Skupiny ani přecházející nerozdělíme.
      if (this.peds.length >= target) {
        const far = (q: Ped) => !q.xing && !q.missionHold && !q.fall && q !== this.fight?.target &&
          (approach && direction ? bridgeDistance(q, p, direction) > 60
            : (q.x - p.x) ** 2 + (q.z - p.z) ** 2 > 115 ** 2) && unseen(q.x, q.y, q.z);
        const gone = new Set<Ped>();
        for (const q of this.peds) {
          if (gone.size >= Math.min(approach ? 10 : 5, missing)) break;
          if (!far(q)) continue;
          if (!q.group) gone.add(q);
          else if (q.group.members[0] === q && q.group.members.every(far)) {
            for (const member of q.group.members) gone.add(member);
          }
        }
        if (gone.size) {
          this.retainPeds(q => !gone.has(q));
          if (approach?.outgoing) {
            for (const q of gone) if (nearPlayer(q) && q.path.bridge && q.path.src.road?.name === name) bridgeNearby--;
          }
        }
      }
    }
    let tries = 0;
    let added = 0;
    if (this.now - this.lastTravelSites >= 10) {
      this.travelSitesCache = this.travelSites();
      this.lastTravelSites = this.now;
    }
    const limit = arriving ? 12 : 25;
    const deadline = arriving ? performance.now() + 1.5 : Infinity;
    while (this.peds.length < target && tries++ < 60 && added < limit) {
      if (arriving && added && performance.now() >= deadline) break;
      const focus = missing > 0 && slots.length > 0 && tries <= (approach ? 60 : 48);
      let path: PedPath, s: number;
      if (focus) {
        // Mezi stejně zaplněnými úseky rozhodne náhodný začátek průchodu.
        let best = Math.floor(this.rnd() * slots.length);
        const start = best;
        for (let i = 1; i < slots.length; i++) {
          const j = (start + i) % slots.length;
          if ((counts.get(slots[j].index) ?? 0) < (counts.get(slots[best].index) ?? 0)) best = j;
        }
        const [slot] = slots.splice(best, 1);
        path = slot.path;
        s = slot.start + this.rnd() * slot.step;
      } else {
        let u = this.rnd() * wsum;
        let source = near[0];
        for (const a of near) { u -= a.weight; if (u <= 0) { source = a; break; } }
        if (!source.paths?.length) continue;
        path = source.paths[Math.floor(this.rnd() * source.paths.length)];
        s = this.rnd() * path.len;
      }
      const src = path.src;
      const pt = this.sample(path, s);
      const d = Math.hypot(pt.x - p.x, pt.z - p.z);
      const charles = path.bridge && src.road?.name === name;
      const onBridge = visitors && charles && visitorSection(pt.x, pt.z);
      const approachBand = approach?.band(pt) ?? -1;
      if (focus && (approach ? approachBand < 0 : supplying ? !stream?.(pt) || (counts.get(band(pt)) ?? 0) >= bandLimit : d > 99 || !onBridge)) continue;
      const fillsApproach = approachBand >= 0 && onApproach(src);
      // Na posledním úseku k bráně udržujeme plynulý přísun. Limit ustupujícího davu platí mimo úseky před hráčem.
      const limitsBridge = approach?.outgoing && charles && nearPlayer(pt) && !fillsApproach;
      if (limitsBridge && bridgeNearby >= bridgeTarget) continue;
      const bandFree = bandLimit - (counts.get(approachBand) ?? 0);
      if (fillsApproach && bandFree <= 0) continue;
      if (!focus && approach && direction && bridgeDistance(pt, p, direction) > 60) continue;
      // Mimo letní špičku po naplnění cíle necháme zbývající místa okolním ulicím.
      if (onBridge && !summer && missing <= 0) continue;
      if (d > (riding ? 155 : 200) || d < (arriving ? 6 : 18)) continue;
      // Koule zahrnuje i krajní členy skupiny. Při běžné chůzi nevzniknou před kamerou.
      if (approach ? !hidden(pt.x, this.groundY(path, pt.x, pt.z), pt.z)
        : !arriving && this.ctx.outdoors && d < (charles ? 90 : 120) && !unseen(pt.x, this.groundY(path, pt.x, pt.z), pt.z)) continue;
      if (occ?.(pt.x, pt.z)) continue;
      if (this.closures.size && spanAt(this.shutOf(path), s, 2.5)) continue;
      // Na mostě mají přijít i z dálky. Jinde má přednost okolí hráče.
      if (d > 120 && !focus && !charles && this.rnd() < 0.6) continue;
      const square = !!src.area;
      const core = inHistoricCore(pt.x, pt.z), park = src.area?.k === 'park';
      const residential = !core && !src.area && src.road?.t !== 'pedestrian';
      const share = groupShare(residential ? 'residential' : core ? 'core' : 'open', hour, dayOff);
      const free = limitsBridge
        ? Math.min(target - this.peds.length, bridgeTarget - bridgeNearby) : target - this.peds.length;
      // Při doplnění jednotlivého místa neobsadí celá skupina rezervu sousedních úseků.
      const available = fillsApproach ? Math.min(free, bandFree) : focus ? Math.min(free, missing) : free;
      const party = gatherGroup(this.pool, groupSize(this.rnd(), share), available, childrenOut(hour), bodyOf);
      if (!party.length) continue;
      const alone = party.length === 1, { seed } = party[0];
      const luggageTrip = touristLuggageTrip(pt.x, pt.z, time.hours, seed,
        this.travelSitesCache.lodgings, this.travelSitesCache.stations);
      const travelGoal = luggageTrip
        ? touristDestination(pt.x, pt.z, luggageTrip, this.travelSitesCache.lodgings, this.travelSitesCache.stations)
        : null;
      // Na dlouhém úseku tvoří vzdálení chodci přísun z obou stran mostu.
      const inbound = (onBridge && d > 90) || (focus && supplying);
      const walkingDirection = travelGoal ? this.travelDirection(path, s, travelGoal)
        : inbound || (focus && approach) ? ((p.x - pt.x) * (pt.bx - pt.ax) > 0 ? 1 : -1) : this.rnd() < 0.5 ? 1 : -1;
      const pace = path.wide && alone ? ((seed >>> 8) % 17 - 8) / 100 : 0;
      const walkSpeed = groupSpeed((square ? 0.8 : 1.05) + this.rnd() * 0.55 + pace, party.length);
      const runner = alone && !travelGoal && runnerHours(time.hours) && !!src.road &&
        ['footway', 'pedestrian', 'path', 'steps'].includes(src.road.t) && this.rnd() < 0.08;
      const origin = crowdOrigin(src.road?.name ?? src.area?.name, core);
      const family = party.some((p) => p.kind === 'child');
      // parta jde ven ze stejného důvodu jako její vedoucí, s dětmi se nejde z kanceláře
      const occasion = travelGoal ? 'tourist' : pedOccasion(seed, pt.x, pt.z, { running: runner, park, royal: origin === 'centre', core, dayOff: dayOff || family, hour });
      // 5. prosince a 30. dubna jdou někteří v maskách; kdo běží nebo jede s kufrem, ne
      const market = MARKET_SQUARES.has(src.area?.name ?? src.road?.name ?? '');
      const masks = travelGoal || runner ? [] : festiveParty(party.map((q) => ({ seed: q.seed, kind: q.kind, female: BODIES[bodyOf(q.seed)].female })), { month: today.m, day: today.d, hour,
        market, bonfire: atBonfire(pt.x, pt.z), children: this.peds.some((q) => q.kind === 'child' && Math.hypot(q.x - pt.x, q.z - pt.z) < 45) });
      const umbrellas = partyUmbrellas(party.map((q) => q.kind), this.rnd, ultraPeople(), (i) => (masks[i] ?? occasion) !== 'mikulas' && !runner,
        (i) => generatePerson(party[i].seed, this.dress!).height >= BIG_CHILD);
      const spots = [];
      // zástup po ose: na mostě, kde by některé místo leželo za hranou desky
      let inView = false, file = false;
      for (let i = 0; i < party.length; i++) {
        const slot = this.slotIn(i, party, path, false, this.childInside(path, walkingDirection, party));
        const along = s - walkingDirection * (file ? i * 0.95 : slot.back);
        // na konci trasy by se členové zástupu slili do jednoho místa
        if (file && (along < 0 || along > path.len)) break;
        const at = Math.max(0, Math.min(path.len, along));
        const from = this.sample(path, at), length = Math.hypot(from.bx - from.ax, from.bz - from.az) || 1;
        const tx = ((from.bx - from.ax) * walkingDirection) / length, tz = ((from.bz - from.az) * walkingDirection) / length;
        const lat = file ? 0 : curbed(path, !alone ? slot.lat : path.wide ? this.walkingLat(path, seed, at, from, -tz, tx) : 0);
        const x = from.x - tz * lat, z = from.z + tx * lat, y = this.groundY(path, x, z);
        if (path.bridge && lat && y - this.groundY(path, from.x, from.z) < -STEP_DOWN) { file = true; spots.length = 0; i = -1; continue; }
        // Krajní člen může být mimo ochrannou kouli kolem osy cesty.
        if (approach && !arriving && (!hidden(x, y, z) || (focus && approach.band({ x, z }) !== approachBand))) { inView = true; break; }
        if (focus && !approach && !supplying && !visitorSection(x, z)) break;
        if (onBridge && !arriving && this.ctx.outdoors && d < 45 && !unseen(x, y, z)) { inView = true; break; }
        // Na široké cestě musí být před založením skupiny volná místa pro všechny její členy.
        if (path.wide && this.peds.some(q => Math.abs(q.y - y) < 1.8 && (q.x - x) ** 2 + (q.z - z) ** 2 < 0.85 ** 2)) break;
        if ((approach || i > 0 || path.wide) &&
            (this.ctx.collision.inside(x, z, y + 0.5) || this.ctx.collision.resolve(x, z, 0.3, y).hit)) break;
        spots.push({ at, tx, tz, lat, x, z, y });
      }
      if (spots.length < party.length) {
        if (approach || path.wide || focus || inView) { this.pool.giveBack(party); continue; }
        this.pool.giveBack(party.slice(spots.length));
      }
      const members: Ped[] = [];
      for (const [i, { at, tx, tz, lat, x, z, y }] of spots.entries()) {
        const person = party[i], why = masks[i] ?? occasion;
        const adult = person.kind === 'adult';
        const umbrella = umbrellas[i];
        const look = distinguishNeighbours(generatePerson(person.seed, { ...this.dress!, umbrella: umbrella || (ultraPeople() && i === 1 && party.length === 2 && umbrellas[0] && person.kind !== 'child') }, undefined, origin, why), x, z, this.peds);
        const dog = i === 0 ? dogProfile(person.seed, walkerChance(time.hours, this.dress!.temp, this.rain, park, core)) : undefined;
        const ped: Ped = {
          id: ++this.pedSerial, worn: wornFor(this.dress!), origin, available: false, kind: person.kind,
          brawlEligible: adult && !family, assertive: adult && assertiveTemperament(person.seed), defensiveFightUsed: false,
          dog, coping: file ? this.now + 1.5 : undefined, laneKept: undefined, narrow: file ? this.now + 1.5 : undefined,
          path, s: at, dir: walkingDirection, speed: runner ? 2.8 + this.rnd() * 0.6 : walkSpeed,
          ...(runner ? { runner: true, walkSpeed } : {}), x, z, y, lat, side: 0, pause: 0,
          umbrella,
          h: Math.atan2(tx, tz), state: STATE.WALK, vx: 0, vz: 0, seed: person.seed, look, occasion: why, umbrellaColor: pedUmbrella(person.seed),
          carried: travelGoal || runner ? undefined : seasonalCarry({ seed: person.seed, kind: person.kind, female: BODIES[bodyOf(person.seed)].female }, why, { day: today, hour, market, local: why !== 'tourist', dog: !!dog }) ?? undefined,
          luggage: !!travelGoal && person.kind !== 'child', travelGoal: i === 0 ? travelGoal ?? undefined : undefined,
          xing: null, lastX: null, lastXt: 0, hitCd: 0, draw: null, hazard: pedHazardMemory(),
        };
        members.push(ped); this.peds.push(ped);
      }
      if (members.length > 1) this.formGroup(members);
      if (approach?.outgoing && charles) bridgeNearby += members.filter(nearPlayer).length;
      if (approach) {
        if (fillsApproach) {
          counts.set(approachBand, (counts.get(approachBand) ?? 0) + members.length);
          missing -= members.length;
        }
      } else {
        if (supplying ? focus : d <= 100) missing -= members.length;
        if (focus) counts.set(band(pt), (counts.get(band(pt)) ?? 0) + members.length);
      }
      added += members.length;
    }
    return target;
  }

  /** Dítě jde na chodníku dál od vozovky: prohodí se strany, když by na jeho místo vyšel okraj u aut. */
  private childInside(path: PedPath, dir: number, people: readonly { kind: BodyKind }[]): boolean {
    if (!path.side || !(people[1]?.kind === 'child' || (ultraPeople() && people.some((p) => p.kind === 'child')))) return false;
    // druhé místo je vpravo; vozovka je vpravo, když jde proti směru silnice po pravém chodníku nebo po směru po levém
    return path.side * dir < 0;
  }

  private chatPlace(ped: Ped): ChatPlace {
    const { road, area } = ped.path.src, streetName = road?.name ?? area?.name, historicCore = inHistoricCore(ped.x, ped.z);
    const near = (sites: readonly { x: number; z: number }[], r: number) => sites.some((p) => Math.hypot(p.x - ped.x, p.z - ped.z) < r);
    const kind = ped.luggage || near(this.travelSitesCache.lodgings, 45) ? 'hotel' : area?.k === 'park' ? 'park'
      : near(this.travelSitesCache.stations, 45) ? 'transit' : !historicCore ? 'residential'
      : ped.path.bridge && streetName === 'Karlův most' ? 'bridge' : 'street';
    return { kind, streetName, historicCore };
  }

  private formGroup(members: Ped[]): void {
    const place = this.chatPlace(members[0]);
    const talk = createChatGroup({ place, month: this.ctx.time.today.m, hour: this.ctx.time.hours, temp: this.dress!.temp, weather: 'clear' }, members.length, this.chatSeed);
    this.chatSeed = talk.seed;
    const group: PedGroup = { members, origin: talk.value.origin, language: textLanguage(talk.value.language), place, standUntil: 0,
      speaker: null, quietUntil: this.now + (members[0].seed % 12) };
    for (const ped of members) ped.group = group;
  }

  /** vzdálenost středu obdélníku zdroje od bodu (pořadí stavby tras) */
  private srcDist(s: Source, x: number, z: number): number {
    const p = s.road?.p ?? s.area?.p;
    if (!p) return 0;
    return Math.hypot((p[0] + p[p.length - 2]) / 2 - x, (p[1] + p[p.length - 1]) / 2 - z);
  }

  /** kolik náhodných lidí už prošlo přípravou účesů */
  private sampled = 0;
  /** slabý stroj (Auto na dně): výška pod nohama se neměří každý snímek */
  coarseGround = false;
  private groundFrame = 0;
  /** stavba tras zdrojů v okolí hráče po snímcích (časový limit), aby spawn nezdržel snímek */
  private prebuild(): void {
    const t0 = performance.now();
    while (this.pending.length && performance.now() - t0 < BUILD_BUDGET_MS) {
      const src = this.pending.pop()!;
      if (!src.removed && !src.paths) this.build(src);
    }
  }

  /** přestavba tras postavených před načtením grafu (po dávkách, ~1,5 ms za snímek) */
  private rebuildStep(): void {
    this.walkVersion++;
    const t0 = performance.now();
    while (this.rebuildQueue.length && performance.now() - t0 < 1.5) {
      const src = this.rebuildQueue.pop()!;
      if (src.removed || !src.paths) continue;
      const old = src.paths;
      for (const p of old) p.dead = true;
      src.paths = undefined;
      const fresh = this.build(src);
      // chodce přesunout na novou trasu (průmět), kdo by stál na vozovce, zmizí
      this.retainPeds((ped) => {
        if (ped.missionHold) return true;
        if (ped.xing && ped.xing.to.path.dead) return false;
        if (!ped.path.dead || ped.path.src !== src) return true;
        let best: PedPath | null = null, bs = 0, bd = ped.aside ? 20 : 2;
        for (const p of fresh) { const pr = projectOnPolyline(p.pts, p.cum, ped.x, ped.z); if (pr.d < bd) { bd = pr.d; best = p; bs = pr.s; } }
        if (!best) return false;
        ped.path = best; ped.s = bs;
        return true;
      });
    }
  }

  update(dt: number, vehicle: RoadHazard | null = null, horn = false, interactWithPlayer = true): void {
    // nedokončená dávka z přípravy příchodu: tenhle snímek zapíše všechny tak jako tak
    this.unwritten = null;
    this.now += dt;
    this.groundFrame++;
    for (const [spot, until] of this.scenes) if (until <= this.now) this.scenes.delete(spot);
    for (let i = this.deviceAlerts.length - 1; i >= 0; i--) if (this.deviceAlerts[i].until <= this.now) this.deviceAlerts.splice(i, 1);
    this.timer -= dt;
    if (this.dress?.jumped) this.timer = Math.min(this.timer, 0.3);
    if (this.timer <= 0 && this.dress) { this.timer = this.dress.jumped ? 0.3 : 1.5; this.redress(); this.spawnTick(); }
    if (this.rebuildQueue.length) this.rebuildStep();
    else if (this.pending.length) this.prebuild();
    else if (this.view.people.prepareCostume(costumeHeads(this.ctx.time.today.m, this.ctx.time.today.d))) { /* jedna maska za snímek */ }
    else if (this.dress && this.sampled < HAIR_SAMPLES) this.view.people.prepareLook(generatePerson(this.sampled++ * 7919 + 13, this.dress, undefined, this.sampled % 2 ? 'local' : 'centre'));
    const { player, collision } = this.ctx;
    const pp = player.pos;
    if (interactWithPlayer) this.advanceFight();
    this.transitNow = null;
    const idx = this.roads?.crossings;
    if (idx) {
      idx.pedFrame++;
      // obsazenost přechodů: chodci, kteří po nich jdou (odkazy na objekty, poloha se aktualizuje níže)
      for (const ped of this.peds) {
        const x = ped.xing;
        if (!x?.walking) continue;
        this.touch(x.c, idx);
        x.c.peds.push(ped);
      }
    }
    const avoidR = personalSpace(false, false);
    const siren = this.roads?.siren() ?? null;
    const service = siren && roadHazard(siren.x, siren.y, siren.z, siren.h, siren.v, siren.spec.length / 2, siren.spec.width / 2, true);
    const react = this.hazards.prepare(vehicle, service) || horn;
    const foot = interactWithPlayer && this.ctx.outdoors && player.mode === 'foot';
    const playerSpeed2 = player.vel.x * player.vel.x + player.vel.z * player.vel.z;
    const playerReaction = foot && !this.ctx.input.uiOpen && !player.swimming && !player.skating && !player.ragdollActive
      && playerSpeed2 >= PLAYER_MIN_SPEED * PLAYER_MIN_SPEED;
    if (playerReaction) {
      this.playerMotion.x = pp.x; this.playerMotion.y = pp.y; this.playerMotion.z = pp.z;
      this.playerMotion.vx = player.vel.x; this.playerMotion.vz = player.vel.z;
    }
    for (let i = 0; i < this.peds.length; i++) {
      const ped = this.peds[i];
      // Rezervace platí i během rozhovoru, který krok chůze přeskočí.
      if (ped.cover && !ped.cover.returning) ped.cover.spot.busy = this.now + 2;
      if (ped.hitCd > 0) ped.hitCd -= dt;
      if (ped.lastXt > 0) ped.lastXt -= dt;
      if (ped.fall) {
        this.stepFall(ped, dt);
        if (ped.fall && foot) this.blockFallenPedestrian(ped);
        continue;
      }
      // Vozidlo ověřuje jen skutečný překryv svého půdorysu s chodcem a jen do 15 m od hráče.
      // Rychlejší auta zůstávají plně pod pravidly nehod VehicleManageru (#192).
      if (ped.hitCd <= 0 && vehicle && vehicleImpactKnocksDown(vehicle.speed, vehicle.halfLength, vehicle.halfWidth)
        && Math.hypot(ped.x - pp.x, ped.z - pp.z) <= 15 && vehicleTouchesPedestrian(ped, vehicle)) {
        const dx = ped.x - vehicle.x, dz = ped.z - vehicle.z, d = Math.hypot(dx, dz), sign = Math.sign(vehicle.speed) || 1;
        this.startFall(ped, d > 1e-4 ? dx / d : vehicle.fx * sign, d > 1e-4 ? dz / d : vehicle.fz * sign, Math.abs(vehicle.speed));
        continue;
      }
      if (playerReaction && this.hazards.knockDownOnContact(ped, this.now, this.playerMotion)) {
        player.vel.x *= PED_FALL_PLAYER_DAMPING;
        player.vel.z *= PED_FALL_PLAYER_DAMPING;
        this.blockFallenPedestrian(ped);
        continue;
      }
      if ((react || ped.hazard.active || ped.startle)
        && this.hazards.step(ped, dt, this.now, vehicle, service, horn, this.roads?.graph, this.hazardTracks)) {
        ped.greeting = false;
        continue;
      }
      if (ped === this.fight?.target) { this.stepFightTarget(ped); continue; }
      if (ped.returnFromFall && this.stepReturnFromFall(ped, dt)) continue;
      if (ped.xing) { ped.greeting = false; this.stepCrossing(ped, dt, vehicle, service); continue; }
      if (ped.favourStep) { ped.favourStep(dt); continue; }
      if (ped.talkLeft && ped.talkLeft > 0) {
        ped.greeting = ped.talkLeft > 3.2 && Number.isFinite(ped.talkLeft);
        ped.talkLeft -= dt; ped.h = Math.atan2(pp.x - ped.x, pp.z - ped.z);
        ped.vx = ped.vz = 0; ped.state = STATE.STAND;
        continue;
      }
      if (!ped.group && (ped.cover || (this.rain >= 0.32 && !this.roofed(ped.x, ped.z, ped.y))) && this.cover.step(ped, this.rain, this.now, dt)) continue;
      // Fyzický kontakt řešíme jen u chodce na trase; křížení a úkrok před vozidlem mají přednost.
      if (playerReaction && !ped.xing && this.hazards.reactToPlayer(ped, dt, this.now, this.playerMotion, this.roads?.graph, this.hazardTracks)) {
        ped.greeting = false;
        continue;
      }
      let response = ped.reaction;
      if (response && this.now >= response.until) {
        ped.reaction = undefined; ped.phone = false; response = undefined;
      }
      if (response && response.kind !== 'flee') {
        ped.greeting = false;
        ped.h = Math.atan2(response.sourceX - ped.x, response.sourceZ - ped.z);
        ped.vx = ped.vz = 0;
        ped.state = response.kind === 'call' ? STATE.POINT
          : response.kind === 'film' ? STATE.WAIT : STATE.STARTLE;
        continue;
      }
      const group = ped.group, lead = group && group.members[0] !== ped ? group.members[0] : null;
      if (lead && !this.keepWithLeader(ped, lead)) continue;
      if (lead && this.playAround(ped, lead, dt)) continue;
      const path = ped.path;
      // Uzavírka vede celou skupinu, rozhoduje za ni vedoucí.
      if (response?.kind === 'flee' && fleeFromAside(ped, response.flightDir, this.asideWorld, dt)) {
        ped.greeting = false;
        ped.y = this.groundY(path, ped.x, ped.z);
        ped.state = STATE.RUN;
        continue;
      }
      if ((this.closures.size || ped.aside) && response?.kind !== 'flee') {
        this.asideWorld.now = this.now;
        const step = stepClosure(ped, group?.members ?? [ped], this.asideWorld, dt);
        if (step) {
          ped.greeting = false;
          ped.y = this.groundY(path, ped.x, ped.z);
          ped.state = step === 'walk' ? STATE.WALK : STATE.STAND;
          continue;
        }
      }
      // Za skupinu rozhoduje vedoucí, ostatní stojí a odcházejí s ním. Kdo z uzavřeného pásu teprve vychází, dívat se nezůstane.
      if (!lead && response?.kind !== 'flee' && (this.scenes.size || ped.sceneWatch) && (!this.closures.size || this.closures.open(ped.x, ped.z, path.bridge))) {
        const at = this.sample(path, ped.s);
        const spot = stepSceneWatch(ped, this.scenes.keys(), at.bx - at.ax, at.bz - at.az, this.now, !!ped.notice, group ? groupReach(group.members.length) : 0);
        if (spot) {
          ped.greeting = false;
          ped.y = this.groundY(path, ped.x, ped.z);
          ped.vx = ped.vz = 0; ped.state = STATE.STAND;
          continue;
        }
      }
      if (group && !lead) this.groupRhythm(ped, group, dt);
      // občas se na náměstí zastaví
      if (ped.pause > 0) {
        ped.pause -= dt;
        if (ped.pause <= 0) ped.viewHeading = undefined;
      }
      else if (!group && path.bridge && ped.lat > 2.8 && path.src.road?.name === 'Karlův most' &&
          this.ctx.settings.quality !== 'low' && !this.closures.size && player.mode !== 'transit' && !ped.runner && !ped.travelGoal && !ped.dog && this.rain < 0.3 &&
          visitorSection(ped.x, ped.z) && visitorTarget(pp.x, pp.z, this.ctx.time.today.m, this.ctx.time.hours, this.density, this.rain) &&
          this.rnd() < dt * 0.055 && !this.crowded(ped)) {
        ped.pause = 3 + this.rnd() * 5;
        ped.viewHeading = bridgeView(ped.x, ped.z, ped.h);
      }
      else if (!group && path.loop && this.rnd() < dt * 0.03 && !this.crowded(ped)) ped.pause = 2 + this.rnd() * 5;
      // vyhnutí se hráči: úkrok stranou a zpomalení
      const dxp = ped.x - pp.x, dzp = ped.z - pp.z;
      const dp = response?.kind === 'flee' || !foot || Math.abs(pp.y - ped.y) > 2.5 ? Infinity : Math.hypot(dxp, dzp);
      let slow = 1;
      if (dp < avoidR + 1.5) {
        if (ped.side === 0) ped.side = this.rnd() < 0.5 ? 1 : -1;
        slow = dp < avoidR ? 0.35 : 0.7;
      } else if (dp > avoidR + 4) ped.side = 0;
      const deviceLook = this.alertNear(ped.x, ped.y, ped.z);
      if (deviceLook) {
        slow = Math.min(slow, 0.58);
        this.deviceReactions.slows++;
      }
      if (deviceLook) this.deviceReactions.looks++;
      if (response?.kind === 'flee') { ped.dir = response.flightDir; ped.pause = 0; ped.viewHeading = undefined; }
      const look = response?.kind === 'flee' ? null : (attention(ped, pp, foot, siren, this.now) ?? deviceLook);
      let moving = response?.kind === 'flee' || (ped.pause <= 0 && !(look && look === siren && !this.chaseNear(ped)));
      const jogging = !!ped.runner && !ped.luggage && runnerHours(this.ctx.time.hours);
      let routeSpeed = response?.kind === 'flee' ? 3.2 : (jogging ? ped.speed : ped.walkSpeed ?? ped.speed) * slow * this.rushed(ped, dt);
      const s0 = ped.s;
      const standing = !!group && (lead ?? ped).pause > 0;
      const slot = group ? this.slotOf(ped, group, standing) : null;
      if (lead) {
        const leadSpeed = Math.hypot(lead.vx, lead.vz);
        ped.dir = lead.dir;
        // po obratu přechází na druhou stranu za zády vedoucího, ne skrz něj
        const swap = Math.abs((ped.latDir === ped.dir ? ped.lat : -ped.lat) - slot!.lat) > 0.55 ? 0.6 : 0;
        let gap = lead.s - lead.dir * (slot!.back + swap) - ped.s;
        if (path.loop) gap -= Math.round(gap / path.len) * path.len;
        else gap = Math.max(-ped.s, Math.min(path.len - ped.s, gap));
        const step = followStep(gap, leadSpeed, dt);
        ped.s += step;
        routeSpeed = dt > 0 ? Math.abs(step) / dt : 0;
        moving = routeSpeed > 0.12;
      } else if (moving) ped.s += ped.dir * routeSpeed * dt;
      // přechod na trase: s pravděpodobností přejde a pokračuje po protější trase
      if (idx && path.xs.length && !path.loop && moving && !lead && (!group || groupTogether(group))) {
        const s1 = Math.max(0, Math.min(path.len, ped.s));
        const lo = Math.min(s0, s1), hi = Math.max(s0, s1);
        let started = false;
        for (const xl of path.xs) {
          if (xl.s < lo || xl.s > hi || (xl.s === s0 && s0 !== s1)) continue;
          if (!xl.c.alive || (ped.lastX === xl.c && ped.lastXt > 0)) continue;
          ped.lastX = xl.c; ped.lastXt = 8;
          if (this.rnd() < P_CROSS && this.startCrossing(ped, xl)) { started = true; break; }
        }
        if (started) { this.stepCrossing(ped, 0, vehicle, service); continue; }
      }
      // U cíle cesty skupina dál jde, dokud všichni její členové nejsou mimo blízký záběr.
      if (ped.travelGoal && Math.hypot(ped.x - ped.travelGoal.x, ped.z - ped.travelGoal.z) < TRAVEL_DOOR) {
        for (const member of group?.members ?? [ped]) {
          member.travelGoal = undefined;
          member.travelDone = true;
        }
      }
      if (path.loop) { ped.s = ((ped.s % path.len) + path.len) % path.len; }
      else {
        if (ped.s > path.len) { ped.s = path.len; ped.dir = -1; }
        if (ped.s < 0) { ped.s = 0; ped.dir = 1; }
      }
      const sp = this.sample(path, ped.s);
      const way = this.direction(path, ped.s, sp), tx = way.x * ped.dir, tz = way.z * ped.dir;
      const tl = Math.hypot(tx, tz) || 1;
      // normála doprava ve směru chůze: chodci se míjejí vpravo
      const nx = -tz / tl, nz = tx / tl;
      if (ped.latDir !== undefined && ped.latDir !== ped.dir) {
        ped.lat = -ped.lat;
        if (ped.away) ped.away = -ped.away;
        [ped.shutRight, ped.shutLeft] = [ped.shutLeft, ped.shutRight];
      }
      ped.latDir = ped.dir;
      const free = slot ? slot.lat : path.wide ? this.keptLat(ped, sp, nx, nz) : FOOT_LAT, own = curbed(path, free);
      const keep = own + this.clearLat(ped, sp, nx, nz, own, group);
      // u obrubníku není místo vedle sebe: skupina jde v zástupu
      if (group && path.curb !== undefined) ped.narrow = this.now + 1.5;
      // úhyb od hráče: na stranu odvrácenou od hráče. Zvolená strana platí, dokud hráč zřetelně nepřejde na ni.
      let dodge = 0, shut = false;
      if (ped.side !== 0) {
        const across = dxp * nx + dzp * nz;
        if (ped.away === undefined || across * ped.away < -DODGE_SWAP) ped.away = across >= 0 ? 1 : -1;
        const open = (side: number) => this.now >= ((side > 0 ? ped.shutRight : ped.shutLeft) ?? 0);
        // za hranou: druhá strana jen tehdy, když má hráče skoro přímo před sebou
        if (!open(ped.away) && Math.abs(across) < DODGE_SWAP && open(-ped.away)) ped.away = -ped.away;
        shut = !open(ped.away);
        if (!shut) dodge = ped.away * Math.max(0, (avoidR + 1.5 - dp)) * 0.9;
      } else ped.away = undefined;
      // Na schodech k Juditě se před rohovým sloupkem přiblíží k ose.
      // Při obcházení uzavírky má přednost odstup od překážky.
      const narrow = path.bridge && !slot && !path.loop && keep === own
        && sp.x > -558 && sp.x < -554 && sp.z > 136.5 && sp.z < 142.5;
      // Stopa vedle chodníku by vedla po koruně zídky nebo ve svahu: jde se po trase, ve skupině v zástupu. Posuzuje se
      // běžné místo ve skupině, ne už zúžené, jinak by se zástup při každém obnovení na snímek rozpadl.
      const camera = this.ctx.camera.position;
      // Na mostě vede stopa vedle osy u kraje i za hranu desky: tam se hlídá pokles i daleko od kamery.
      if ((path.bridge || (path.side && (ped.x - camera.x) ** 2 + (ped.z - camera.z) ** 2 < LANE_NEAR ** 2)) && keep === own) {
        const usual = group ? this.slotIn(group.members.indexOf(ped), group.members, path, standing, this.childInside(path, ped.dir, group.members)).lat : keep;
        if (this.raisedLane(ped, usual)) for (const p of group?.members ?? [ped]) p.narrow = p.coping = this.now + 1.5;
      }
      const up = keep === own && ped.coping !== undefined && this.now < ped.coping && Math.abs(keep) >= 0.2;
      // Obrubník omezuje cíl až po úhybu: za něj jen tak daleko, jak vede uzavírka. Komu nezbylo místo, ten do hráče nejde.
      let aim = (narrow ? 0.32 : up ? 0 : keep) + dodge;
      if (path.curb !== undefined) {
        const to = Math.max(Math.min(-path.curb, keep), Math.min(Math.max(path.curb, keep), aim));
        if (dodge && Math.abs(to - aim) > 0.1) shut = true;
        aim = to;
      }
      const side = (aim - ped.lat) * Math.min(1, dt * (up ? 6 : 3));
      // odstup od uzavírky (a návrat z něj) se dělá krokem, ne skluzem
      const strolls = keep !== own || (ped.side === 0 && Math.abs(ped.lat) > 1.5);
      // Po obratu je pravá stopa na opačné straně. Omez i přesun mezi stopami, ale nech rychlý úhyb před hráčem.
      const most = strolls ? SIDESTEP * dt : path.wide && !dodge ? REJOIN_SPEED * dt : Infinity;
      const lat0 = ped.lat;
      ped.lat += Math.max(-most, Math.min(most, side));
      let x = sp.x + nx * ped.lat, z = sp.z + nz * ped.lat;
      const around = this.aroundObstacles(ped, x, z);
      const avoided = around !== null;
      if (around) {
        const r = collision.resolve(around.x, around.z, 0.35, ped.y, 1.8);
        x = r.x; z = r.z;
      }
      if (Math.abs(ped.lat) > 0.9 || ((path.wide || (group && Math.abs(ped.lat) > 0.6)) && (x - pp.x) ** 2 + (z - pp.z) ** 2 < 70 ** 2)) {
        const r = this.pushedOut(ped, x, z);
        // vedle vedoucího se nevejde: chvíli jde za ním
        if (lead && !standing && Math.hypot(r.x - x, r.z - z) > 0.25) ped.narrow = this.now + 1.5;
        x = r.x; z = r.z;
      }
      // Úhyb by shodil chodce přes hranu: zkusí druhou stranu, návrat k ose a cestu bez úkroku, do hráče přitom nejde.
      // Kdo u hrany uvázl, hlídá se i po otočení: jeho pruh v novém směru může ležet za hranou.
      const watched = dodge !== 0 || avoided || ped.atEdge;
      // bez místa k úhybu se k hráči na dotek nepřibližuje
      const toPlayer = shut && Math.hypot(x - pp.x, z - pp.z) < Math.min(dp, PASS_GAP);
      if (toPlayer || (watched && this.overEdge(ped, x, z))) {
        ped.atEdge = true;
        const went = Math.sign(ped.lat - lat0);
        if (!toPlayer && went) ped[went > 0 ? 'shutRight' : 'shutLeft'] = this.now + EDGE_HOLD;
        let free = false;
        for (const lat of [lat0 - Math.sign(lat0) * Math.min(Math.abs(lat0), SIDESTEP * dt), lat0]) {
          // náhradní místo projde stejnou kontrolou jako běžný krok a výška se měří až po odsunutí
          let cx = sp.x + nx * lat, cz = sp.z + nz * lat;
          const by = this.aroundObstacles(ped, cx, cz);
          ({ x: cx, z: cz } = collision.resolve(by?.x ?? cx, by?.z ?? cz, 0.35, ped.y, 1.8));
          if (this.overEdge(ped, cx, cz) || Math.hypot(cx - pp.x, cz - pp.z) < Math.min(dp, PASS_GAP)) continue;
          ped.lat = lat; x = cx; z = cz; free = true;
          break;
        }
        if (free) ped.stuck = 0;
        else {
          // nikde volno: stojí a po chvíli se otočí a jde zpátky
          ped.s = s0; ped.lat = lat0; x = ped.x; z = ped.z; moving = false;
          if ((ped.stuck = (ped.stuck ?? 0) + dt) >= STUCK_TURN) { const head = lead ?? ped; head.dir = -head.dir; ped.stuck = 0; }
        }
      } else if (ped.atEdge && !dodge && !avoided && Math.abs(ped.lat - keep) < 0.05) ped.atEdge = false;
      // Odsunutí od zdi, soch a překážek smí chodce posunout jen tak rychle, jak umí ukročit, a nikdy skrz zábradlí, ať je
      // jakkoli dlouhé. Skutečné přesazení si polohu nastaví samo (`keepWithLeader`).
      const far = Math.hypot(x - ped.x, z - ped.z), most1 = (routeSpeed + SIDE_SPEED) * dt;
      if (far > most1) {
        if (collision.rayDistance(ped.x, ped.z, x, z, ped.y + 0.6, true, ped.y + 0.6) < far - 1e-6) {
          // stojí a stopu stahuje k ose: s cílem pořád za zábradlím by tu po otočení stál napořád
          ped.s = s0; ped.lat = lat0 - Math.sign(lat0) * Math.min(Math.abs(lat0), SIDESTEP * dt); x = ped.x; z = ped.z; moving = false;
          if ((ped.stuck = (ped.stuck ?? 0) + dt) >= STUCK_TURN) { const head = lead ?? ped; head.dir = -head.dir; ped.stuck = 0; }
        // sestup z koruny zídky (`up`) zůstává rychlý, ne ale úhyb před hráčem
        } else if (!up || dodge) {
          x = ped.x + (x - ped.x) * most1 / far; z = ped.z + (z - ped.z) * most1 / far;
        }
      }
      const v = moving ? routeSpeed : 0;
      ped.vx = (tx / tl) * v; ped.vz = (tz / tl) * v;
      ped.x = x; ped.z = z;
      this.footY(ped, x, z);
      ped.state = response?.kind === 'flee' || (moving && (jogging || (lead !== null && routeSpeed > 2.2))) ? STATE.RUN : moving ? STATE.WALK : STATE.STAND;
      ped.h = look ? Math.atan2(look.x - x, look.z - z) : standing && !moving ? this.facing(ped, group!)
        : !moving && ped.viewHeading !== undefined ? ped.viewHeading : Math.atan2(tx, tz);
      // gesta a držení za ruku jen v Ultra (rozhodnutí o rozpočtu), nižší kvality stojí a chodí jako dřív
      if (standing && !moving && !look && group!.speaker && ultraPeople())
        ped.state = group!.speaker === ped ? STATE.TALK : ped.seed % 10 < 3 && ped.kind !== 'child' ? STATE.FOLDED : STATE.LISTEN;
      if (ped.dog) this.cleanAfterDog(ped, moving);
    }
    this.retireArrivedTravellers();
    const gestures = ultraPeople();
    for (const ped of this.peds) {
      if (!gestures || !ped.group) ped.shelters = ped.under = undefined;
      else if (ped.group.members[0] === ped) shareUmbrellas(ped.group.members);
      if (ped.group || ped.hand) this.holdHand(ped);
      ped.gaze = gestures && !ped.play ? this.listenTo(ped) : undefined;
      if (this.scenes.size || ped.sceneWatch) { this.noticeScene(ped); this.attendScene(ped, dt); }
      else { ped.notice = ped.gazeAt = undefined; this.turnBack(ped, dt); }
    }
    this.chat.update(dt, this.peds, this.now, this.rain);
    this.hitTimer -= dt;
    if (this.roads && this.hitTimer <= 0) { this.hitTimer = 0.2; this.countHits(); }
    this.tours.update(this.ctx, this.density > 0 ? this.dress : null, this.rain, this.closures);
    if (interactWithPlayer) {
      this.tryStartDefensiveFight();
      this.offerFightInteraction();
    }
    this.view.write(this.peds, this.rain > 0.15, dt, this.ctx.camera.position, this.tours.visible);
    this.dogs.update(this.peds, dt, this.rain, this.dress?.temp ?? 12);
  }

  /** Majitel přistoupí k hromádce a předkloní se pro ni (předklon jen v Ultra, jinak u ní postojí). */
  private cleanAfterDog(ped: Ped, moving: boolean): void {
    const clean = ped.dog!.clean;
    if (!clean || moving) { if (ped.bending) { ped.posePhase = undefined; ped.bending = false; } return; }
    const pose = cleanupPose(clean.t), at = cleanupSpot(ped.x, ped.z, clean, pose.step);
    const free = this.ctx.collision.resolve(at.x, at.z, 0.3, ped.y, 1.8);
    ped.h = Math.atan2(clean.x - ped.x, clean.z - ped.z);
    ped.x = free.x; ped.z = free.z; ped.y = this.groundY(ped.path, free.x, free.z);
    ped.bending = pose.bend !== undefined && ultraPeople();
    ped.posePhase = ped.bending ? pose.bend : undefined;
    ped.state = ped.bending ? STATE.BEND : pose.bend === undefined ? STATE.WALK : STATE.STAND;
  }

  /** V dešti bez deštníku se jde rychleji, s kapucí jen o něco; přidává se postupně. */
  private rushed(ped: Ped, dt: number): number {
    const wet = this.rain > 0.32 && ultraPeople() && !ped.runner && !ped.umbrella && !ped.under && !this.roofed(ped.x, ped.z, ped.y), goal = !wet ? 1 : ped.look.wear?.head === 'hood' || ped.look.wear?.head === 'parka' ? 1.1 : 1.3;
    return ped.rush = goal + ((ped.rush ?? 1) - goal) * Math.exp(-dt / 1.2);
  }

  /** děti vedle dospělých jen v Ultra, jinde beze změny */
  private slotIn(i: number, people: readonly { kind: BodyKind; seed: number }[], path: PedPath, standing: boolean, mirror: boolean): { lat: number; back: number } {
    if (path.wide && people.length === 1) return squareSlot(people[0].seed);
    // Při zastavení se k sobě jen otočí, nepřejdou přitom do protisměru.
    if (path.wide && people.length === 2) return squareSlot(people[0].seed, i, people[1].kind === 'child');
    return ultraPeople() ? familySlot(i, people, path.wide, standing, mirror) : groupSlot(i, people.length, path.wide, standing, mirror);
  }

  /** Místo člena ve skupině; na náměstí a v parku volněji než na chodníku. */
  private slotOf(ped: Ped, group: PedGroup, standing: boolean): { lat: number; back: number } {
    const { members } = group;
    const slot = (i: number) => this.slotIn(i, members, ped.path, standing, this.childInside(ped.path, ped.dir, members)), own = slot(members.indexOf(ped));
    // kde se vedle vedoucího nevejde, jde za ním
    if ((!standing || this.now < (ped.coping ?? 0)) && this.now < (ped.narrow ?? 0)) return { lat: slot(0).lat, back: members.indexOf(ped) * 0.95 };
    // pod společným deštníkem se jde těsněji
    if (standing || members.length !== 2 || !ped.under || this.rain <= 0.15) return own;
    const lead = slot(0).lat;
    return { lat: lead + Math.sign(own.lat - lead) * UNDER_ONE, back: own.back };
  }

  /** Posluchači se dívají na mluvčího, mluvčí na některého z nich. */
  private listenTo(ped: Ped): Ped | undefined {
    const { group } = ped, speaker = group?.speaker;
    if (!group || !speaker) return undefined;
    return speaker !== ped ? speaker : group.members.find((p) => p !== ped && !p.play);
  }

  /** Dospělý vede dítě za ruku, když jde vedle něj; část dvojic se drží také. */
  private holdHand(ped: Ped): void {
    const { group } = ped, other = group?.members[0] === ped ? group.members[1] : undefined;
    const pair = other && (other.kind === 'child' || (group!.members.length === 2 && ped.kind === other.kind && (ped.seed >>> 9) % 100 < COUPLE_SHARE * 100));
    const calm = (p: Ped) => (p.state === STATE.WALK || p.state === STATE.WAIT) && !p.play && !p.phone && !p.fall && !p.greeting;
    if (!pair || !ultraPeople() || ped.dog || !calm(ped) || !calm(other)) { ped.hand = undefined; return; }
    const dx = other.x - ped.x, dz = other.z - ped.z;
    if (!canHold(dx, dz, other.h - ped.h, !!ped.hand)) { ped.hand = undefined; return; }
    const side = dx * Math.cos(ped.h) - dz * Math.sin(ped.h) > 0 ? 'left' : 'right';
    // pravá ruka nese deštník (i ten, který se po dešti teprve zavírá a sklání) nebo táhne kufr
    if (side === 'right' ? ped.luggage || (this.rain > 0.32 && ped.umbrella) || holdsRight(ped.draw?.canopy) : holdsRight(other.draw?.canopy)) { ped.hand = undefined; return; }
    if (ped.hand?.ped !== other || ped.hand.side !== side) ped.hand = { ped: other, side };
  }

  /** V hovoru se posluchači dívají na mluvčího a mluvčí do kroužku. */
  private facing(ped: Ped, group: PedGroup): number {
    let x = 0, z = 0, n = 0;
    for (const p of group.members) if (p !== ped && !p.play) { x += p.x; z += p.z; n++; }
    const target = group.speaker && group.speaker !== ped ? group.speaker : n ? { x: x / n, z: z / n } : null;
    return target ? Math.atan2(target.x - ped.x, target.z - ped.z) : ped.h;
  }

  /** Vedoucí občas skupinu zastaví k řeči, počká na opozdilce a nerozejde se, dokud ostatní nepřejdou. */
  private groupRhythm(ped: Ped, group: PedGroup, dt: number): void {
    if (group.members.some((p) => p !== ped && (p.xing !== null || !!p.fall || (p.talkLeft ?? 0) > 0 || Math.hypot(p.x - ped.x, p.z - ped.z) > 5))) {
      ped.pause = Math.max(ped.pause, 0.4);
      return;
    }
    if (ped.pause > 0 || ped.travelGoal || ped.reaction) return;
    const { path } = ped, end = Math.min(ped.s, path.len - ped.s);
    if (this.rnd() >= dt * (path.loop ? STOP_CHANCE.open : STOP_CHANCE.sidewalk)) return;
    if (!path.loop && (end < 3 || path.xs.some((x) => Math.abs(x.s - ped.s) < 4))) return;
    if (this.crowded(ped)) return;
    ped.pause = STOP_SECONDS[0] + this.rnd() * (STOP_SECONDS[1] - STOP_SECONDS[0]);
    group.standUntil = this.now + ped.pause;
    group.quietUntil = Math.min(group.quietUntil, this.now + 1);
  }

  /** Člen zůstává na trase vedoucího. Vrací false, když tento snímek nemá chodit (čeká, až vedoucí přejde). */
  private keepWithLeader(ped: Ped, lead: Ped): boolean {
    if (ped.path === lead.path && !lead.xing) return true;
    ped.play = undefined;
    ped.vx = ped.vz = 0; ped.state = STATE.STAND;
    if (lead.xing) return false;
    const near = projectOnPolyline(lead.path.pts, lead.path.cum, ped.x, ped.z);
    if (near.d > 6) {
      // vedoucí zmizel z dohledu trasy: dospělý jde dál sám, dítě se zařadí hned k němu
      if (ped.kind !== 'child') { leaveGroup(ped); return !ped.path.dead; }
      if (Math.hypot(ped.x - this.ctx.player.pos.x, ped.z - this.ctx.player.pos.z) < 90 && !outOfView(this.ctx.camera)(ped.x, ped.y, ped.z)) return false;
      ped.s = lead.s; ped.path = lead.path; ped.lat = 0; ped.latDir = lead.dir; ped.dir = lead.dir;
      // přesazení mimo dohled, ne krok: meze rychlosti úhybu se na něj nevztahují
      ped.x = lead.x; ped.z = lead.z;
      return true;
    }
    ped.path = lead.path; ped.dir = lead.dir; this.settleOnPath(ped, near.s);
    return true;
  }

  /** Naváže na trasu z místa, kde chodec právě stojí: odchylku od osy převezme do `lat`. */
  private settleOnPath(ped: Ped, s: number): void {
    ped.s = s;
    const p = this.sample(ped.path, s), way = this.direction(ped.path, s, p), tx = way.x * ped.dir, tz = way.z * ped.dir, l = Math.hypot(tx, tz) || 1;
    ped.lat = Math.max(-4, Math.min(4, ((ped.x - p.x) * -tz + (ped.z - p.z) * tx) / l));
    ped.latDir = ped.dir;
  }

  /** Konec hry: dítě se z místa, kde je, vrací na své místo ve skupině. */
  private stopPlay(ped: Ped, lead: Ped): void {
    if (!ped.play) return;
    ped.play = undefined; ped.dir = lead.dir;
    this.settleOnPath(ped, projectOnPolyline(lead.path.pts, lead.path.cum, ped.x, ped.z).s);
  }

  /** Děti si hrají kolem dospělého jen na náměstích a v parcích; jinde jdou na svém místě ve skupině. */
  private playAround(ped: Ped, lead: Ped, dt: number): boolean {
    const area = lead.path.src.area;
    if (ped.kind !== 'child' || !area || !lead.path.loop || lead.reaction || this.rain > 0.3) { this.stopPlay(ped, lead); return false; }
    if ((ped.x - this.ctx.player.pos.x) ** 2 + (ped.z - this.ctx.player.pos.z) ** 2 > 80 ** 2) {
      this.stopPlay(ped, lead);
      return false;
    }
    let play = ped.play;
    if (!play && this.now < (ped.playAgain ?? 0)) return false;
    if (!play || this.now >= play.until) {
      const mate = lead.group!.members.find((p) => p !== ped && p.kind === 'child');
      const pick = mate?.play && this.rnd() < 0.7 ? { x: mate.x, z: mate.z }
        : playTarget(lead.x + lead.vx, lead.z + lead.vz, this.rnd(), this.rnd());
      const run = this.rnd() < 0.55;
      if (!this.playable(ped.x, ped.z, pick.x, pick.z, ped.y, area)) {
        // u vozovky, koleje nebo zdi si nehraje: jde na svém místě vedle dospělého a zkusí to o kus dál
        ped.playAgain = this.now + 0.5;
        this.stopPlay(ped, lead);
        return false;
      }
      play = ped.play = { ...pick, until: this.now + 1 + this.rnd() * 2.6, speed: run ? 2.3 + this.rnd() * 0.5 : 1.3 };
      if (run) this.onPlay?.(ped.x, ped.y, ped.z);
    }
    const dx = play.x - ped.x, dz = play.z - ped.z, d = Math.hypot(dx, dz), step = Math.min(d, play.speed * dt);
    if (step > 0.001) {
      const moved = this.ctx.collision.resolve(ped.x + (dx / d) * step, ped.z + (dz / d) * step, 0.25, ped.y, 1.4);
      ped.vx = (moved.x - ped.x) / dt; ped.vz = (moved.z - ped.z) / dt;
      ped.x = moved.x; ped.z = moved.z; ped.h = Math.atan2(dx, dz);
      ped.state = play.speed > 2 ? STATE.RUN : STATE.WALK;
    } else {
      ped.vx = ped.vz = 0; ped.state = STATE.STAND; ped.h = Math.atan2(lead.x - ped.x, lead.z - ped.z);
    }
    ped.y = this.groundY(lead.path, ped.x, ped.z);
    // pro případ, že se dítě vrátí na trasu, drží krok s dospělým
    ped.s = lead.s; ped.dir = lead.dir;
    return true;
  }

  /** Volná cesta v ploše náměstí nebo parku: žádná zeď, voda, vozovka s provozem ani koleje. */
  private playable(ax: number, az: number, bx: number, bz: number, y: number, area: AreaRec): boolean {
    const { terrain, collision } = this.ctx, d = Math.hypot(bx - ax, bz - az);
    if (!this.closures.openLine(ax, az, bx, bz, false, 0.6)) return false;
    if (!pointInArea(bx, bz, area) || terrain.isWater(bx, bz) || Math.abs(terrain.heightAt(bx, bz) - terrain.heightAt(ax, az)) > 0.6) return false;
    if (collision.rayDistance(ax, az, bx, bz, y + 0.6) < d + 0.2 && d > 0.05) {
      if (collision.rayDistance(ax, az, bx, bz, y + 0.6) < d - 0.01 || collision.resolve(bx, bz, 0.3, y, 1.4).hit) return false;
    }
    for (const band of this.tracks.query(bx, bz, d + 6)) if (!clearOfBand(ax, az, bx, bz, band, band.r + 0.6)) return false;
    if (!this.roads) return false;
    const { graph } = this.roads, data = graph.d;
    let free = true;
    for (const e of graph.edgesNear(bx, bz, d + 14, (edge) => (data.ways.flags[data.edges.way[edge]] & WAY.AI) !== 0 && (data.edges.flags[edge] & (EDGE.CAR_F | EDGE.CAR_B)) !== 0)) {
      const r = data.ways.w[data.edges.way[e]] / 2 + PLAY_ROAD_GAP;
      graph.forEachSeg(e, (sx, sz, ex, ez) => { if (free && !clearOfBand(ax, az, bx, bz, { ax: sx, az: sz, bx: ex, bz: ez }, r)) free = false; });
      if (!free) return false;
    }
    return true;
  }

  /** Is a still-present eyewitness currently close enough and facing the player with a clear line of sight? */
  watched(): boolean {
    if (!this.ctx.canTravel || !this.witnessIds.size) { this.watchedCache = false; return false; }
    if (this.now - this.watchCheckedAt < 0.2) return this.watchedCache;
    this.watchCheckedAt = this.now;
    const player = this.ctx.player.pos;
    for (const ped of this.peds) {
      if (!this.witnessIds.has(ped.id)) continue;
      const dx = player.x - ped.x, dz = player.z - ped.z, dist = Math.hypot(dx, dz);
      if (dist > BRAWL_WITNESS_RANGE || Math.abs(player.y - ped.y) > 2) continue;
      const towardPlayer = Math.atan2(dx, dz);
      if (Math.abs(angleDiff(ped.h, towardPlayer)) > (ped.phone ? 1.25 : 0.95)) continue;
      if (this.ctx.collision.rayDistance(ped.x, ped.z, player.x, player.z, ped.y + 1.2) < dist - 0.2) continue;
      this.watchedCache = true;
      return true;
    }
    this.watchedCache = false;
    return false;
  }

  /** Vazba na záznam a kamery; bez ní (testy) se rozhoduje jen podle svědků. */
  law: { repeatOffender(): boolean; cameraSees(x: number, z: number, y: number): boolean } | null = null;

  /** Leaving the street or entering an interior ends the transient encounter; the wanted alert remains saved. */
  stopFight(): void {
    if (this.fight) this.endFight(true);
  }

  private advanceFight(): void {
    const fight = this.fight;
    if (!fight) return;
    if (!this.ctx.settings.streetFights || !this.ctx.canTravel) { this.endFight(true); return; }
    if (fight.mode === 'down') {
      if (this.now >= fight.downUntil) this.endFight(false);
      return;
    }
    const player = this.ctx.player.pos, target = fight.target;
    const dx = player.x - target.x, dz = player.z - target.z, dist = Math.hypot(dx, dz);
    const view = this.ctx.collision.rayDistance(player.x, player.z, target.x, target.z, player.y + 1.15);
    if (shouldBreakFight(dist, view >= dist - 0.2)) { this.endFight(true); return; }
    if (fight.temper === 'defend' && this.now >= fight.nextOpponentStrikeAt && dist <= BRAWL_PUNCH_RANGE + 0.2) this.opponentStrike(fight);
  }

  private stepFightTarget(ped: Ped): void {
    const fight = this.fight;
    if (!fight || fight.target !== ped) return;
    const player = this.ctx.player.pos;
    ped.h = Math.atan2(player.x - ped.x, player.z - ped.z);
    ped.vx = ped.vz = 0;
    if (fight.mode === 'down') {
      ped.fightPose = { kind: 'down', startedAt: this.now, until: fight.downUntil };
      ped.posePhase = undefined;
      ped.state = STATE.DOWN;
      return;
    }
    const pose = ped.fightPose;
    if (pose && this.now < pose.until) {
      ped.state = pose.kind === 'punch' ? STATE.PUNCH : pose.kind === 'down' ? STATE.DOWN : STATE.STARTLE;
      ped.posePhase = pose.kind === 'punch' ? Math.min(Math.PI * 2, (this.now - pose.startedAt) * 9) : undefined;
    } else {
      ped.fightPose = undefined;
      ped.posePhase = undefined;
      ped.state = fight.temper === 'yield' ? STATE.STARTLE : STATE.STAND;
    }
  }

  private beginFight(target: Ped, firstActor: 'player' | 'pedestrian'): void {
    if (this.fight || !this.ctx.settings.streetFights || !this.ctx.canTravel) return;
    const now = this.now;
    const role = playerRole(firstActor);
    const fight: StreetFight = {
      id: `street-${Math.floor(this.ctx.time.abs * 1000)}-${++this.fightSerial}`,
      target, role, temper: firstActor === 'player' ? victimReaction(target.seed, target.assertive) : 'defend', stamina: 1, mode: 'active', nextPlayerStrikeAt: now,
      nextOpponentStrikeAt: now + BRAWL_COUNTER_DELAY, guardUntil: 0, downUntil: 0, reported: false,
    };
    this.fight = fight;
    target.pause = Math.max(target.pause, 30);
    target.phone = false;
    target.reaction = undefined;
    target.fightPose = undefined;
    this.ctx.player.face(target.x, target.z);
    this.ctx.hud.setFight({ stamina: fight.stamina, role: fight.role, down: false });
    if (firstActor === 'player') {
      this.ctx.hud.notify(t('law.fight.started'), 'info');
      this.playerStrike(fight);
      // Bázlivý se nepere: po první ráně uteče a zavolá policii.
      if (this.fight === fight && fight.temper === 'flee' && fight.mode === 'active') { this.endFight(false); return; }
    } else {
      this.ctx.hud.notify(t('law.fight.attacked'), 'bad');
      this.opponentStrike(fight);
    }
    this.stepFightTarget(target);
  }

  private playerStrike(fight: StreetFight): void {
    if (fight !== this.fight || fight.mode !== 'active' || this.now < fight.nextPlayerStrikeAt) return;
    const player = this.ctx.player;
    const cost = punchCost(player.skills.boxing, player.skills.strength);
    if (player.stamina < cost) { this.ctx.hud.notify(t('law.fight.tired'), 'bad'); return; }
    player.face(fight.target.x, fight.target.z);
    player.stamina = Math.max(0, player.stamina - cost);
    player.setFightPose('punch', BRAWL_PUNCH_SECONDS);
    fight.nextPlayerStrikeAt = this.now + 0.88;
    const dx = fight.target.x - player.pos.x, dz = fight.target.z - player.pos.z, dist = Math.hypot(dx, dz);
    const view = this.ctx.collision.rayDistance(player.pos.x, player.pos.z, fight.target.x, fight.target.z, player.pos.y + 1.15);
    if (dist <= BRAWL_PUNCH_RANGE && view >= dist - 0.2) {
      fight.stamina = Math.max(0, fight.stamina - punchImpact(player.skills.boxing, player.skills.strength));
      fight.target.fightPose = { kind: 'stagger', startedAt: this.now, until: this.now + 0.42 };
      fight.nextOpponentStrikeAt = Math.max(fight.nextOpponentStrikeAt, this.now + 0.68);
    }
    this.reportFight(fight);
    this.ctx.hud.setFight({ stamina: fight.stamina, role: fight.role, down: false });
    if (fight.stamina <= 0.001) this.knockDown(fight);
  }

  private opponentStrike(fight: StreetFight): void {
    if (fight !== this.fight || fight.mode !== 'active') return;
    fight.nextOpponentStrikeAt = this.now + BRAWL_COUNTER_DELAY;
    fight.target.fightPose = { kind: 'punch', startedAt: this.now, until: this.now + BRAWL_PUNCH_SECONDS };
    const player = this.ctx.player;
    const blocked = fight.guardUntil >= this.now;
    player.stamina = Math.max(0, player.stamina - counterCost(blocked));
    this.reportFight(fight);
    this.ctx.hud.notify(t(blocked ? 'law.fight.blocked' : 'law.fight.struck'), blocked ? 'good' : 'bad', 2200);
  }

  private guard(): void {
    const fight = this.fight;
    if (!fight || fight.mode !== 'active') return;
    fight.guardUntil = this.now + BRAWL_GUARD_SECONDS;
    this.ctx.player.setFightPose('guard', BRAWL_GUARD_SECONDS);
  }

  private knockDown(fight: StreetFight): void {
    fight.mode = 'down';
    fight.downUntil = this.now + BRAWL_KNOCKDOWN_SECONDS;
    fight.target.fightPose = { kind: 'down', startedAt: this.now, until: fight.downUntil };
    this.ctx.hud.setFight({ stamina: 0, role: fight.role, down: true });
  }

  private endFight(escaped: boolean): void {
    const fight = this.fight;
    if (!fight) return;
    this.fight = null;
    const target = fight.target, player = this.ctx.player.pos;
    leaveGroup(target);
    target.fightPose = undefined;
    target.posePhase = undefined;
    target.phone = false;
    const sample = this.sample(target.path, target.s);
    target.reaction = {
      kind: 'flee', until: this.now + 6, sourceX: player.x, sourceZ: player.z,
      flightDir: fleeingDirection(sample.bx - sample.ax, sample.bz - sample.az, target.x - player.x, target.z - player.z),
    };
    target.pause = 0;
    this.ctx.player.setFightPose(null);
    this.ctx.hud.setFight(null);
    const fled = !escaped && fight.mode === 'active';
    this.ctx.hud.notify(t(escaped ? 'law.fight.escaped' : fled ? 'law.fight.fled' : 'law.fight.over'), escaped || fled ? 'info' : 'good');
  }

  private reportFight(fight: StreetFight): void {
    if (fight.reported) return;
    const target = fight.target;
    const witnesses: Ped[] = [];
    for (const ped of this.peds) {
      if (ped === target || ped.dog || Math.abs(ped.y - target.y) > 2) continue;
      if ((ped.x - target.x) ** 2 + (ped.z - target.z) ** 2 > BRAWL_WITNESS_RANGE ** 2) continue;
      const dist = Math.hypot(ped.x - target.x, ped.z - target.z);
      if (this.ctx.collision.rayDistance(target.x, target.z, ped.x, ped.z, target.y + 1.2) < dist - 0.2) continue;
      witnesses.push(ped);
      if (witnesses.length >= BRAWL_WITNESS_LIMIT) break;
    }
    // Kdo utíká, ten útok ohlásí sám, i když ho nikdo jiný neviděl.
    const victimCalls = fight.role === 'initiator' && fight.temper === 'flee';
    const camera = this.law?.cameraSees(target.x, target.z, target.y + 1.2) ?? false;
    if (!witnesses.length && !victimCalls && !camera) return;
    const bodies = witnesses.map(ped => BODIES[ped.look.body].kind);
    const reactions = witnessReactions(witnesses.map((ped, i) => ({ seed: ped.seed, kind: bodies[i], distance: Math.hypot(ped.x - target.x, ped.z - target.z), handsFull: ped.occasion === 'mikulas' })));
    const stateBefore = this.ctx.wanted.state;
    const incidentId = fight.id;
    this.ctx.wanted.report({
      id: incidentId,
      role: fight.role,
      observers: [
        ...(victimCalls ? [target, ...witnesses] : witnesses).map(ped => ({ id: `ped-${ped.id}`, kind: 'witness' as const })),
        ...(camera ? [{ id: 'street', kind: 'camera' as const }] : []),
      ],
      kind: 'brawl', repeat: this.law?.repeatOffender() ?? false,
      called: victimCalls || reactions.includes('call'), filmed: camera || reactions.includes('film'),
    }, this.ctx.time.abs);
    fight.reported = true;
    this.witnessIds.clear();
    witnesses.forEach((ped, index) => {
      this.setBystanderResponse(ped, reactions[index], target.x, target.z);
      this.witnessIds.add(ped.id);
    });
    this.watchCheckedAt = -Infinity;
    this.watchedCache = witnesses.length > 0;
    if (this.ctx.wanted.state.level > stateBefore.level) this.ctx.hud.notify(t(victimCalls || reactions.includes('call') ? 'law.fight.called' : 'law.fight.witnessed'), 'bad');
    this.ctx.save();
  }

  private setBystanderResponse(ped: Ped, kind: BystanderReaction, x: number, z: number): void {
    // kdo utíká, bere s sebou celou skupinu: rozhodne vedoucí, ostatní ho následují
    const lead = ped.group?.members[0];
    if (kind === 'flee' && lead && lead !== ped) {
      if (lead !== this.fight?.target) { if (lead.reaction?.kind !== 'flee') this.setBystanderResponse(lead, kind, x, z); return; }
      kind = 'watch'; // vedoucí se zrovna pere: kdo je s ním, zůstane a dívá se
    }
    // Mikuláš má v ruce berlu, telefon nevytáhne
    if (ped.occasion === 'mikulas' && kind !== 'flee') kind = 'watch';
    const sample = this.sample(ped.path, ped.s);
    const duration = kind === 'flee' ? 6 : kind === 'watch' ? 4 : 9;
    const dir = fleeingDirection(sample.bx - sample.ax, sample.bz - sample.az, ped.x - x, ped.z - z);
    ped.reaction = { kind, until: this.now + duration, sourceX: x, sourceZ: z, flightDir: dir };
    ped.phone = kind === 'call' || kind === 'film';
    ped.greeting = false;
    ped.pause = 0;
    ped.h = Math.atan2(x - ped.x, z - ped.z);
    if (kind === 'flee') ped.dir = dir;
  }

  private fightTarget(): Ped | null {
    const candidates = this.fightCandidates;
    candidates.length = 0;
    for (const ped of this.peds) {
      ped.available = this.canFightPed(ped);
      if (ped.available) candidates.push(ped);
    }
    const player = this.ctx.player.pos;
    return chooseFightTarget({ x: player.x, y: player.y, z: player.z, heading: this.ctx.rig.yaw }, candidates);
  }

  private canFightPed(ped: Ped): boolean {
    return ped.brawlEligible && !ped.dog && !ped.xing && !ped.favourStep && !(ped.talkLeft && ped.talkLeft > 0)
      && !ped.fightPose && !ped.reaction;
  }

  private offerFightInteraction(): void {
    if (!this.ctx.settings.streetFights || !this.ctx.canTravel || this.ctx.input.uiOpen) return;
    const fight = this.fight;
    if (fight) {
      if (fight.mode === 'down') return;
      this.ctx.offerInteraction({ key: 'KeyE', label: t('law.fight.guard'), dist: 0, priority: true, action: () => this.guard() });
      this.ctx.offerInteraction({ key: 'KeyF', label: t('law.fight.attack'), dist: 0, priority: true, action: () => this.playerStrike(fight) });
      return;
    }
    const target = this.fightTarget();
    if (!target) return;
    const dist = Math.hypot(target.x - this.ctx.player.pos.x, target.z - this.ctx.player.pos.z);
    this.ctx.offerInteraction({ key: 'KeyF', label: t('law.fight.start'), dist, action: () => this.beginFight(target, 'player') });
  }

  private tryStartDefensiveFight(): void {
    if (this.fight || !this.ctx.settings.streetFights || !this.ctx.canTravel || this.ctx.input.uiOpen) return;
    const player = this.ctx.player;
    if (player.speed < 5) return;
    for (const ped of this.peds) {
      if (!this.canFightPed(ped) || ped.defensiveFightUsed) continue;
      const distance = Math.hypot(ped.x - player.pos.x, ped.z - player.pos.z);
      if (!startsDefensiveFight({ enabled: this.ctx.settings.streetFights, assertive: ped.assertive && !ped.defensiveFightUsed,
        speed: player.speed, distance, height: Math.abs(ped.y - player.pos.y), cooldown: 0 })) continue;
      ped.defensiveFightUsed = true;
      this.beginFight(ped, 'pedestrian');
      return;
    }
  }

  private startFall(ped: Ped, nx: number, nz: number, closingSpeed: number): boolean {
    if (ped.fall) return true;
    const heading = fallHeading(nx, nz, ped.h);
    const handle = this.physics?.startPedestrianFall(ped.look, ped.x, ped.y, ped.z, heading,
      pedestrianFallVelocity(nx, nz, closingSpeed)) ?? null;
    ped.fall = { elapsed: 0, handle };
    ped.returnFromFall = undefined;
    if (handle) handle.avatar.root.visible = this.renderVisible;
    ped.h = heading;
    ped.vx = ped.vz = 0;
    ped.greeting = false;
    ped.state = STATE.FALL;
    ped.posePhase = 0;
    ped.xing = null;
    ped.hazard.playerUntil = 0;
    ped.hazard.playerReturning = false;
    ped.hitCd = PED_IMPACT_COOLDOWN;
    this.stats.knockdowns++;
    if (handle) this.stats.ragdolls++;
    return true;
  }

  private stepFall(ped: Ped, dt: number): void {
    const fall = ped.fall!;
    fall.elapsed += dt;
    if (fall.handle?.active) {
      ped.x = fall.handle.x; ped.y = fall.handle.y; ped.z = fall.handle.z;
    }
    const stage = pedestrianFallStage(fall.elapsed);
    ped.posePhase = pedestrianFallLean(fall.elapsed);
    if (stage === 'fall' || stage === 'down') ped.state = STATE.FALL;
    else if (stage === 'getup') {
      ped.state = STATE.GETUP;
      if (fall.handle) this.physics?.posePedestrianGetUp(fall.handle, (fall.elapsed - PED_DOWN_UNTIL) / PED_GETUP_SECONDS);
    } else {
      if (fall.handle) this.physics?.posePedestrianGetUp(fall.handle, 1);
      this.physics?.cancelPedestrianFall(fall.handle);
      ped.fall = undefined;
      ped.posePhase = undefined;
      ped.state = STATE.STAND;
      const near = this.linkAt(ped.x, ped.z, ped.path, -Infinity);
      if (near) { ped.path = near.path; ped.s = near.s; ped.lat = 0; }
      const target = this.sample(ped.path, ped.s);
      ped.returnFromFall = { until: this.now + PED_FALL_REACTION_SECONDS, x: target.x, z: target.z };
      ped.hazard.playerCooldown = Math.max(ped.hazard.playerCooldown, this.now + 1);
    }
  }

  private stepReturnFromFall(ped: Ped, dt: number): boolean {
    const target = ped.returnFromFall;
    if (!target) return false;
    if (this.now < target.until) {
      const player = this.ctx.player.pos;
      ped.h = Math.atan2(player.x - ped.x, player.z - ped.z);
      ped.state = STATE.STARTLE;
      ped.vx = ped.vz = 0;
      return true;
    }
    const dx = target.x - ped.x, dz = target.z - ped.z, distance = Math.hypot(dx, dz);
    if (distance < 0.065) {
      ped.returnFromFall = undefined;
      return false;
    }
    const step = Math.min(PED_FALL_RETURN_SPEED * dt, distance);
    const resolved = this.ctx.collision.resolve(ped.x + dx / distance * step, ped.z + dz / distance * step,
      PED_FALL_PLAYER_RADIUS, ped.y, 1.8);
    ped.vx = dt > 0 ? (resolved.x - ped.x) / dt : 0;
    ped.vz = dt > 0 ? (resolved.z - ped.z) / dt : 0;
    ped.x = resolved.x; ped.z = resolved.z;
    ped.y = this.groundY(ped.path, ped.x, ped.z);
    const walking = Math.hypot(ped.vx, ped.vz) > 0.15;
    if (walking) ped.h = Math.atan2(ped.vx, ped.vz);
    ped.state = walking ? STATE.WALK : STATE.STAND;
    return true;
  }

  private readonly headContact = new Vector3();
  private readonly footContact = new Vector3();

  private blockFallenPedestrian(ped: Ped): void {
    const player = this.ctx.player, pos = player.pos;
    const handle = ped.fall?.handle, avatar = handle?.active ? handle.avatar : null;
    if (Math.abs(pos.y - ped.y) > 0.75 || Math.hypot(pos.x - ped.x, pos.z - ped.z) > 2.4) return;
    const head = this.headContact, foot = this.footContact;
    if (avatar) {
      avatar.chinPoint(head);
      avatar.footPoint(1, foot);
    } else {
      const length = ped.look.height * (ped.posePhase ?? 0);
      head.set(ped.x + Math.sin(ped.h) * length, ped.y, ped.z + Math.cos(ped.h) * length);
      foot.set(ped.x, ped.y, ped.z);
    }
    const contact = fallenPedestrianContact(pos.x, pos.z, foot.x, foot.z, head.x, head.z,
      PED_FALL_BLOCK_RADIUS + PED_FALL_PLAYER_RADIUS);
    if (!contact) return;
    const wall = this.ctx.collision.resolve(contact.x, contact.z, PED_FALL_PLAYER_RADIUS, pos.y);
    pos.x = wall.x; pos.z = wall.z;
    const speed = player.vel.x * contact.nx + player.vel.z * contact.nz;
    if (speed < 0) {
      player.vel.x -= speed * contact.nx;
      player.vel.z -= speed * contact.nz;
    }
    player.sync();
  }

  private retireArrivedTravellers(): void {
    if (!this.peds.some(ped => ped.travelDone)) return;
    const p = this.ctx.viewCenter ?? this.ctx.player.pos;
    const unseen = outOfView(this.ctx.camera);
    const mustStay = (ped: Ped) => ped.missionHold ||
      ((ped.x - p.x) ** 2 + (ped.z - p.z) ** 2 < 45 ** 2 && !unseen(ped.x, ped.y, ped.z));
    this.retainPeds(ped => !ped.travelDone || (ped.group ? ped.group.members.some(mustStay) : mustStay(ped)));
  }

  /** Uvolní krátkodobá ragdoll těla, když zmizí jejich dlaždice nebo chodec opustí dohled. */
  private retainPeds(keep: (ped: Ped) => boolean): void {
    const retained: Ped[] = [];
    let gone: Ped[] | undefined;
    for (const ped of this.peds) {
      if (keep(ped)) retained.push(ped);
      else {
        if (ped.fall?.handle) this.physics?.cancelPedestrianFall(ped.fall.handle);
        if (ped.group) (gone ??= []).push(ped);
      }
    }
    this.peds = retained;
    if (gone) this.leaveBehind(gone);
  }

  /** Kdo odešel z davu, odejde i ze skupiny; bez dospělého dítě ve městě nezůstane. */
  private leaveBehind(gone: readonly Ped[]): void {
    let orphans: Set<Ped> | undefined;
    for (const ped of gone) {
      const group = ped.group;
      if (!group) continue;
      leaveGroup(ped);
      const rest = group.members.length ? group.members : this.peds.filter((p) => p.kind === 'child' && !p.group);
      if (!rest.some((p) => p.kind !== 'child')) for (const p of rest) (orphans ??= new Set()).add(p);
      // vést musí dospělý
      const adult = group.members.findIndex((p) => p.kind !== 'child');
      if (adult > 0) group.members.unshift(...group.members.splice(adult, 1));
    }
    if (orphans) this.retainPeds((p) => { if (!orphans!.has(p)) return true; p.group = undefined; return false; });
  }

  /** stav přechodu z minulého snímku vynulovat při prvním zápisu v tomto snímku */
  private touch(c: Crossing, idx: CrossingIndex): void {
    if (c.pedStamp === idx.pedFrame) return;
    c.pedStamp = idx.pedFrame; c.peds.length = 0; c.waiting = 0;
  }

  /**
   * Chodec došel na trase ke konci přechodu: sobě i své skupině najde volné místo k čekání a pruh na zebře
   * a připraví lomenou čáru na protější trasu. Když není kde stát, nepřechází a jde dál.
   */
  private startCrossing(ped: Ped, xl: XLink): boolean {
    const idx = this.roads!.crossings;
    const c = xl.c, way = xl.k === 0 ? 1 : -1;
    const from = idx.end(c, xl.k, { x: 0, z: 0 }), to = idx.end(c, xl.k === 0 ? 1 : 0, { x: 0, z: 0 });
    // čára přechodu přes zeď nebo zábradlí se nechodí
    if (this.walled(ped.path, from.x, from.z, to.x, to.z)) return false;
    const link = this.linkAt(to.x, to.z, ped.path, xl.s, true);
    if (!link) return false;
    const party = ped.group ? ped.group.members : [ped];
    // přes uzavírku čeká na mezeru jen pár lidí, ostatní jdou dál
    if (!this.closures.openLine(from.x, from.z, to.x, to.z, ped.path.bridge) && party.length + this.peds.reduce((n, q) => n + (q.xing?.c === c && !q.xing.walking ? 1 : 0), 0) > MAX_WATCHING) return false;
    const dx = to.x - from.x, dz = to.z - from.z, l = Math.hypot(dx, dz) || 1, fx = dx / l, fz = dz / l;
    const places = this.waitingPlaces(ped, party, xl.s, (x, z) => (x - from.x) * fx + (z - from.z) * fz < 0.8 && !this.walled(ped.path, x, z, from.x, from.z));
    if (!places) return false;
    const used: number[] = [];
    for (const q of this.peds) if (q.xing?.c === c) used.push(q.xing.lane * way);
    const lane = pickLane(used, party.length > 1 ? [0, ABREAST] : [0]), speed = Math.max(1.15, ped.speed * 1.15);
    // skutečná lomená čára každého člena (čekací místo, pruh); kdo by v pruhu šel překážkou, jde po ose
    const walks: { pts: number[]; lat: number }[] = [];
    for (const [i, p] of party.entries()) {
      let walk: { pts: number[]; lat: number } | undefined;
      for (const lat of [lane + (i % 2) * ABREAST, 0]) {
        const ox = -fz * lat, oz = fx * lat;
        const pts = [places[i].x, places[i].z, from.x + ox, from.z + oz, to.x + ox, to.z + oz, link.x + ox, link.z + oz];
        const chain = [p.x, p.z, ...pts];
        if (chain.some((_, k) => k % 2 === 0 && k + 3 < chain.length && this.walled(ped.path, chain[k], chain[k + 1], chain[k + 2], chain[k + 3]))) continue;
        walk = { pts, lat };
        break;
      }
      if (!walk) return false;
      walks.push(walk);
    }
    for (const [i, p] of party.entries()) {
      const { pts, lat } = walks[i];
      p.play = undefined; p.lastX = c; p.lastXt = 8;
      p.xing = { c, walking: false, wait: 0, q: 0, pts, cum: lengths(pts), len: 0, to: { path: link.path, s: link.s }, speed, lane: lat * way, way };
      p.xing.len = p.xing.cum[3];
    }
    ped.s = xl.s;
    return true;
  }

  /** Kde u přechodu počká celá parta: co nejblíž, ale nikdo v druhém, ve zdi ani na vozovce. */
  private waitingPlaces(ped: Ped, party: readonly Ped[], s: number, beforeKerb: (x: number, z: number) => boolean): { x: number; z: number }[] | null {
    const { path } = ped, at = this.sample(path, s), l = Math.hypot(at.bx - at.ax, at.bz - at.az) || 1;
    const tx = ((at.bx - at.ax) * ped.dir) / l, tz = ((at.bz - at.az) * ped.dir) / l;
    const own = ped.group ? this.slotOf(ped, ped.group, false) : null;
    const places = party.map((p) => {
      if (p === ped) return { x: ped.x, z: ped.z };
      const slot = this.slotOf(p, ped.group!, false), lat = slot.lat - own!.lat;
      return { x: ped.x - tz * lat - tx * slot.back, z: ped.z + tx * lat - tz * slot.back };
    });
    const shifts = [{ x: 0, z: 0 }];
    for (let k = -3; k <= 6; k++) {
      const back = s - ped.dir * k * 0.7;
      if (back < 0 || back > path.len) continue;
      const q = this.sample(path, back);
      for (const lat of [-0.7, 0, 0.7]) shifts.push({ x: q.x - tz * lat - ped.x, z: q.z + tx * lat - ped.z });
    }
    shifts.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
    const taken: { x: number; z: number }[] = [];
    for (const q of this.peds) {
      if (party.includes(q) || Math.abs(q.x - ped.x) > 9 || Math.abs(q.z - ped.z) > 9 || Math.abs(q.y - ped.y) > 2.5) continue;
      if (q.xing && !q.xing.walking) taken.push({ x: q.xing.pts[0], z: q.xing.pts[1] });
      else if (stands(q)) taken.push(q);
    }
    const bands = this.roadBands(ped.x, ped.z, 9);
    const shift = freeShift(places, shifts, taken, (x, z) => beforeKerb(x, z) && this.closures.open(x, z, path.bridge) && bands.every((b) => clearOfBand(x, z, x, z, b, b.r))
      && !this.ctx.collision.resolve(x, z, 0.3, ped.y, 1.8).hit);
    return shift && places.map((p) => ({ x: p.x + shift.x, z: p.z + shift.z }));
  }

  /** vozovky s provozem a jízdní dráhy MHD v okolí jako pásy, na kterých se nestojí */
  private roadBands(x: number, z: number, radius: number): BlockSeg[] {
    const bands: BlockSeg[] = [];
    for (const t of this.tracks.query(x, z, radius)) bands.push(t);
    const { graph } = this.roads!, d = graph.d;
    for (const e of graph.edgesNear(x, z, radius + 8, (edge) => (d.ways.flags[d.edges.way[edge]] & WAY.AI) !== 0 && (d.edges.flags[edge] & (EDGE.CAR_F | EDGE.CAR_B)) !== 0)) {
      const r = d.ways.w[d.edges.way[e]] / 2 + 0.1;
      graph.forEachSeg(e, (ax, az, bx, bz) => bands.push({ ax, az, bx, bz, r }));
    }
    return bands;
  }

  /** Leží bod ve vozovce s provozem nebo v jízdní dráze MHD? */
  onRoadway(x: number, z: number): boolean {
    return !!this.roads && this.roadBands(x, z, 2).some((b) => !clearOfBand(x, z, x, z, b, b.r));
  }

  /** přidá do `out` chodce (i skupinky) do `r` metrů od bodu */
  peopleWithin(x: number, z: number, r: number, out: { x: number; y: number; z: number }[]): void {
    for (const q of this.peds) if (Math.hypot(q.x - x, q.z - z) < r) out.push({ x: q.x, y: q.y, z: q.z });
  }

  /** Je do `r` metrů od bodu nějaký chodec? */
  someoneAt(x: number, z: number, r: number): boolean {
    return this.peds.some((q) => Math.hypot(q.x - x, q.z - z) < r);
  }

  /** Stojí tak blízko někdo jiný, že by se tu dva zastavili v sobě? */
  private crowded(ped: Ped): boolean {
    return this.peds.some((q) => q !== ped && (!ped.group || q.group !== ped.group) && (stands(q) || (q.xing !== null && !q.xing.walking))
      && Math.hypot(q.x - ped.x, q.z - ped.z) < STAND_GAP + (ped.group ? ABREAST : 0));
  }

  /** Kdo přechod vzdal, pokračuje po trase z místa, kde právě stojí. */
  private leaveCrossing(ped: Ped): void {
    ped.lastX = ped.xing!.c; ped.lastXt = 30; ped.xing = null;
    this.settleOnPath(ped, projectOnPolyline(ped.path.pts, ped.path.cum, ped.x, ped.z).s);
  }

  /** Nejbližší chodec vpředu ve stejném pruhu a směru; `gap` se měří podél přechodu. */
  private laneFront(ped: Ped, x: PedCrossing): { gap: number; speed: number } | null {
    const at = x.q - x.cum[1];
    let gap = Infinity, speed = 0;
    for (const o of this.peds) {
      const y = o.xing;
      if (o === ped || !y || y.c !== x.c || !y.walking || y.way !== x.way || Math.abs(y.lane - x.lane) >= STAND_GAP) continue;
      const d = y.q - y.cum[1] - at;
      if (d < 0 || (d === 0 && o.id > ped.id) || d >= gap) continue;
      gap = d; speed = y.speed;
    }
    return gap < 4 ? { gap, speed } : null;
  }

  /** smí chodec vstoupit na přechod? */
  private mayEnter(p: Ped, x: PedCrossing, vehicle: RoadHazard | null, service: RoadHazard | null): boolean {
    const r = this.roads!, idx = r.crossings, c = x.c;
    if (c.carStamp === idx.carFrame && c.danger) return false;
    if (!this.closures.mayCross(x.pts[2], x.pts[3], x.pts[4], x.pts[5], p.path.bridge, x.len / x.speed)) return false;
    if (vehicleBlocksCrossing(p.y, x, vehicle) || vehicleBlocksCrossing(p.y, x, service) || this.transitThreat(c, x)) return false;
    const control = r.policeControl?.() ?? null;
    if (control && policeControlsCrossing(control, c.node, c.ctrl, c.x, c.z)) return policePedestrianMayStart(control, Math.atan2(c.ax, c.az));
    if (c.ctrl >= 0) {
      const remaining = r.signalGreenLeft ? r.signalGreenLeft(c.ctrl, c.group)
        : greenLeft(r.signalTime(), ctrlOffset(c.ctrl), c.group === 0 ? 1 : 0);
      if (remaining !== null) return signalEntry(remaining, x.len + 1.2, x.speed);
    }
    // nesemaforový: při dlouhé frontě aut pozdržet další skupinu chodců
    const carWait = c.carStamp === idx.carFrame ? c.carWait : 0;
    c.holdUntil = holdForQueue(carWait, this.now, c.holdUntil);
    return this.now >= c.holdUntil;
  }

  /** vůz MHD (oba směry, celá souprava po koleji) by chodce na přechodu zastihl (#109) */
  private transitThreat(c: Crossing, x: PedCrossing): boolean {
    if (!this.transitNow) this.transitNow = this.roads!.transit();
    // konce přechodu ve směru chůze (lomená čára chodník – konec – konec – chodník) a cesta k prvnímu z nich
    const p = x.pts;
    for (const t of this.transitNow) {
      if (!ROAD_KINDS.has(t.kind) || Math.abs(t.x - c.x) > 200 || Math.abs(t.z - c.z) > 200) continue;
      if (tramThreat(p[2], p[3], p[4], p[5], t, x.cum[1], x.speed)) return true;
    }
    return false;
  }

  /**
   * Smí vykročit odtud, kde stojí? Kdo ještě nedošel na své místo, by přes roh uřízl zeď nebo zábradlí: pak dojde dál a
   * ptá se znovu. Z místa samého je čára ověřená při `startCrossing`, takže se nikdo nezasekne; paprsek se vrhá jen po
   * posunu aspoň o `RECHECK_STEP`.
   */
  private openFrom(ped: Ped, x: PedCrossing): boolean {
    if (Math.hypot(x.pts[0] - ped.x, x.pts[1] - ped.z) <= 0.05) return true;
    if (x.shut && Math.hypot(x.shut.x - ped.x, x.shut.z - ped.z) < RECHECK_STEP) return false;
    if (!this.walled(ped.path, ped.x, ped.z, x.pts[2], x.pts[3])) return true;
    x.shut = { x: ped.x, z: ped.z };
    return false;
  }

  private stepCrossing(ped: Ped, dt: number, vehicle: RoadHazard | null, service: RoadHazard | null): void {
    const x = ped.xing!, c = x.c, idx = this.roads!.crossings;
    const lead = ped.group?.members[0];
    const follows = lead && lead !== ped;
    if (!x.walking) {
      x.wait += dt;
      // o vstupu rozhoduje vedoucí za všechny; vzdá-li to, vrací se s ním, a kdo se zdržel, až když už přešel, jde za ním sám
      const together = !!follows && lead.xing?.c === c, late = !!follows && !together && lead.path === x.to.path;
      if (follows && !together && !late) { this.leaveCrossing(ped); return; }
      if ((together ? lead.xing!.walking : (late || !ped.group || partyReady(ped.group)) && !this.chaseNear(ped) && this.mayEnter(ped, x, vehicle, service))
        && this.openFrom(ped, x)) {
        x.walking = true;
        // vychází z místa, kde právě je, i když ke svému místu ještě nedošel
        x.pts[0] = ped.x; x.pts[1] = ped.z; x.cum = lengths(x.pts); x.len = x.cum[3];
        this.stats.crossed++;
        this.touch(c, idx);
        c.peds.push(ped);
      } else if (x.wait > (c.ctrl >= 0 ? 75 : 35)) {
        // nedočkal se: pokračuje po své trase
        this.leaveCrossing(ped);
        this.stats.gaveUp++;
        return;
      } else if (c.ctrl < 0 && this.now >= c.holdUntil) { this.touch(c, idx); c.waiting++; }
    }
    // z chodníku vykročí s odstupem za tím, kdo jde před ním ve stejném pruhu, a na zebře ho nedohání
    let held = false;
    if (x.walking && x.q < x.cum[1]) {
      const front = this.laneFront(ped, x);
      if (front) { x.speed = Math.min(x.speed, front.speed); held = front.gap < LANE_GAP; }
    }
    if (x.walking && !held) {
      x.q += x.speed * (this.chaseNear(ped) ? 1.7 : 1) * dt;
      if (x.q >= x.len) {
        // na protější trase pokračuje náhodným směrem
        ped.path = x.to.path; ped.s = x.to.s;
        ped.dir = ped.travelGoal ? this.travelDirection(ped.path, ped.s, ped.travelGoal) : this.rnd() < 0.5 ? 1 : -1;
        ped.xing = null; ped.lastX = c; ped.lastXt = 20;
        this.settleOnPath(ped, projectOnPolyline(ped.path.pts, ped.path.cum, ped.x, ped.z).s);
        return;
      }
    }
    if (!x.walking) {
      const gx = x.pts[0] - ped.x, gz = x.pts[1] - ped.z, d = Math.hypot(gx, gz);
      if (d > 0.02) {
        const step = Math.min(d, 1.2 * dt);
        ped.x += (gx / d) * step; ped.z += (gz / d) * step;
        ped.vx = (gx / d) * 1.2; ped.vz = (gz / d) * 1.2;
        this.footY(ped, ped.x, ped.z);
        ped.h = Math.atan2(gx, gz); ped.state = STATE.WALK;
        return;
      }
    }
    // poloha na lomené čáře
    const q = x.q, cum = x.cum, p = x.pts;
    let i = 0;
    while (i < 2 && cum[i + 1] < q) i++;
    const seg = (cum[i + 1] - cum[i]) || 1;
    const t = Math.min(1, (q - cum[i]) / seg);
    const ax = p[i * 2], az = p[i * 2 + 1], bx = p[i * 2 + 2], bz = p[i * 2 + 3];
    const px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
    // směr: při chůzi po úseku, při čekání k protějšímu konci
    const dx = x.walking ? bx - ax : p[4] - p[0], dz = x.walking ? bz - az : p[5] - p[1];
    const dl = Math.hypot(dx, dz) || 1;
    const v = x.walking && !held ? x.speed : 0;
    ped.vx = (dx / dl) * v; ped.vz = (dz / dl) * v;
    ped.x = px; ped.z = pz;
    this.footY(ped, px, pz);
    ped.h = Math.atan2(dx, dz);
    ped.state = v > 0 ? STATE.WALK : STATE.WAIT;
  }

  /** střety chodců s auty provozu a vozidly MHD (měření akceptace; nemají se stávat) */
  private countHits(): void {
    const r = this.roads!;
    const cars = r.cars();
    const transit = this.transitNow ?? r.transit();
    for (const p of this.peds) {
      if (p.hitCd > 0) continue;
      let hit: 'car' | 'tram' | 'bus' | null = null;
      for (const c of cars) {
        const dx = p.x - c.x, dz = p.z - c.z;
        if (dx * dx + dz * dz > 25 || Math.abs(p.y - c.y) > 2.5) continue;
        const fx = Math.sin(c.h), fz = Math.cos(c.h);
        const t = Math.max(-c.spec.capsuleHalf, Math.min(c.spec.capsuleHalf, dx * fx + dz * fz));
        if (Math.hypot(dx - fx * t, dz - fz * t) < c.spec.capsuleRadius + 0.25) { hit = 'car'; break; }
      }
      if (!hit) for (const t of transit) {
        if (!ROAD_KINDS.has(t.kind)) continue;
        const dx = p.x - t.x, dz = p.z - t.z;
        if (Math.abs(dx) > t.length || Math.abs(dz) > t.length) continue;
        if (transitBodyHit(p.x, p.z, t)) { hit = t.kind === 'tram' ? 'tram' : 'bus'; break; }
      }
      if (!hit) continue;
      p.hitCd = 3;
      if (hit === 'car') this.stats.pedHits++; else if (hit === 'tram') this.stats.tramHits++; else this.stats.busHits++;
      if (p.xing?.walking) this.stats.crossingHits++;
    }
  }

  /** chodci mimo přecházení na vozovce v zóně přechodu přes silnici s provozem (měření: má být 0) */
  pedsOnZebra(): number {
    const idx = this.roads?.crossings;
    if (!idx) return 0;
    let n = 0;
    for (const p of this.peds) {
      if (p.xing?.walking) continue;
      for (const c of idx.near(p.x, p.z, 25, this.tmpNear)) {
        if (!c.ai) continue;
        const dx = p.x - c.x, dz = p.z - c.z;
        // souřadnice v osách přechodu: napříč (osa) a podél silnice
        const across = Math.abs(dx * c.ax + dz * c.az), along = Math.abs(dx * c.az - dz * c.ax);
        if (across < c.hw - 0.3 && along < ZEBRA_HALF) { n++; break; }
      }
      this.tmpNear.length = 0;
    }
    return n;
  }

  releaseFavour(p: Ped, walked: boolean): void {
    delete p.favourStep;
    const stalePath = p.path.dead || p.path.src.removed;
    if ((walked || stalePath) && this.peds.includes(p)) {
      const near = this.linkAt(p.x, p.z, p.path, -Infinity);
      if (near) { p.path = near.path; p.s = near.s; }
      else if (stalePath) this.retainPeds(q => q !== p);
    }
    p.talkLeft = 4;
  }

  get list(): readonly Ped[] { return this.peds; }

  /** Pěšiny kolem bodu pro stopy ve sněhu z doby před příchodem hráče; null, dokud se tu trasy teprve stavějí. */
  trailsNear(x: number, z: number, radius: number): Trail[] | null {
    if (this.rebuildQueue.length) return null;
    const out: Trail[] = [];
    for (const src of this.sources.query(x, z, radius)) {
      if (!src.paths) return null;
      const r = src.road, side = !!r && SIDEWALK_ROADS.has(r.t) && !isBuildingPassage(r);
      if (r?.t === 'steps') continue;
      for (const p of src.paths) {
        let half = 0.45, walks = 5;
        if (r) {
          const b = bboxOf(r.p), crowd = Math.min(5, src.weight / ((r.t === 'pedestrian' ? 2 : 1) * Math.min(3, 0.3 + Math.hypot(b[2] - b[0], b[3] - b[1]) / 60)));
          half = side ? 0.95 : Math.max(0.35, Math.min(5, r.w / 2 - (r.t === 'pedestrian' ? 1 : 0.4)));
          walks = Math.round(Math.max(side ? 7 : 4, Math.min(60, half * 3 * crowd)));
        } else if (src.area!.k !== 'park') { half = 4.5; walks = inHistoricCore(x, z) ? 16 : 6; }
        out.push({ pts: p.pts, cum: p.cum, half, walks, bridge: p.bridge });
      }
    }
    return out;
  }
  get count(): number { return Math.min(Pedestrians.MAX, this.peds.length + this.tours.visible.length); }
  setVisible(v: boolean): void {
    this.renderVisible = v;
    this.view.setVisible(v);
    for (const ped of this.peds) {
      const avatar = ped.fall?.handle?.avatar;
      if (avatar) avatar.root.visible = v;
    }
  }
}

/** odsazení od osy cesty ve směru chůze (míjení vpravo) */
const FOOT_LAT = 0.7;

/** dosah kolem ulice (m), ve kterém se hledají okolní vozovky */
const LANE_REACH = 15;
/** hlouběji než o tolik ve vozovce je chodec vidět na silnici */
const LANE_DEPTH = 0.5;
/** o kolik nejvýš se stopa posune za obrubník */
const LANE_SHIFT = 4;
/** kratší průchod obslužnou komunikací je vjezd, trasa ho přejde */
const LANE_RUN = 7;
const LIVING_STREET = ROAD_CLASSES.indexOf('living_street');
interface Lanes { ai: number[]; bar: number[] }

/** jak hluboko leží bod ve vozovce (záporné číslo: jak daleko je od obrubníku); dál než 1 m od obrubníku `-Infinity` */
function depthIn(segs: number[], x: number, z: number): number {
  let best = -Infinity;
  for (let i = 0; i < segs.length; i += 9) {
    if (x < segs[i] || x > segs[i + 1] || z < segs[i + 2] || z > segs[i + 3]) continue;
    const ax = segs[i + 4], az = segs[i + 5], ex = segs[i + 6], ez = segs[i + 7];
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
    const dx = ax + ex * t - x, dz = az + ez * t - z, depth = segs[i + 8] - Math.sqrt(dx * dx + dz * dz);
    if (depth > best) best = depth;
  }
  return best;
}

const curbed = (path: { curb?: number }, lat: number): number => path.curb === undefined ? lat : Math.max(-path.curb, Math.min(path.curb, lat));
/**
 * rezerva chodníku za okrajem vozovky (m): chodec stojí až FOOT_LAT od osy trasy, auto v krajním pruhu sahá
 * ~0,6 m k okraji vozovky
 */
const ROAD_MARGIN = 0.4;
/** děti si hrají nejblíž metr a půl od okraje vozovky */
const PLAY_ROAD_GAP = 1.5;
/** poloviční šířka pruhů zebry podél silnice (roadGeometry.ts) */
const ZEBRA_HALF = 1.6;
/** poloměr pásu jízdní dráhy MHD od osy vozu: polovina vozu 1,25 m, chodec 0,3 m a jeho odsazení FOOT_LAT */
const TRANSIT_BAND = 2.4;
