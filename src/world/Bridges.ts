import { Polyline } from '../core/util';
import { cutCechAsphalt } from '../roads/cechSett';
import { curveBridgeRail } from '../roads/trackCurve';
import { bubnyDepth, bubnyPiers, bubnyProfile, bubnyRails } from './bubnyViaduct';
import { ROKYTKA_DEPTH, ROKYTKA_HALF_WIDTH, rokytkaAxis, rokytkaMasonry, rokytkaProfile, rokytkaRails, rokytkaTracks } from './rokytkaViaduct';
import { NOVE_SPOJENI_ANCHOR, NOVE_SPOJENI_HALF_WIDTH, NOVE_SPOJENI_TRACK_DEPTH, noveSpojeniFloors, noveSpojeniLevel, noveSpojeniLow, noveSpojeniMasonry, noveSpojeniProfile, noveSpojeniRails, noveSpojeniTracks } from './noveSpojeniViaduct';
import { SEIFERTOVA_ANCHOR, SEIFERTOVA_LEVEL, seifertovaAxis, seifertovaFloors, seifertovaMasonry, seifertovaRails, seifertovaTracks } from './seifertovaViaduct';
import { NEGRELLI_DEPTH, negrelliAxis, negrelliHalfWidth, negrelliMasonry, negrelliProfile, negrelliRails } from './negrelliViaduct';
import { trojaStopDistance } from '../roads/trojaGround';
import { applyDeckProfile, profiledAxis } from './deckProfiles';
import { barrandovApproach, fitBarrandov } from './barrandovApproach';
import { fieldHeight } from './heightfield';
import { inSpojovaci, libenRailHeight } from './spojovaci';
import { roadEnds, roadStarts } from './roadEnds';
import { rampId, rampLevel, rampLevels } from './strakonickaRamp';
import { onUpperRoad, strakonickaGuardAxes, upperHeight, slabDepth as strakonickaDepth } from './strakonicka';
import { offsetEdge } from '../roads/platformProfile';
import { carriageLift } from '../roads/surfaceLevels';
import { vytonLights, vytonDeck, vytonRails, vytonSection, vytonWalk, vytonWires } from './vytonProfile';
import { stationDeck, stationTracks } from './prubeznaStation';
import { naSlupiDeck } from './naSlupi';
import { archNorth, archSouth, stairStart, stairWidth, stairX, stairY, terraceArch, terraceBack, terraceEnd, terraceFloor, terraceHeight, terraceStart, terraceWest, treadCount } from './charlesTerrace';
import { settToneGlsl, settToneTexture } from './settTone';
import { sightseeingRoute } from '../transit/Sightseeing';
import { CHARLES_FOOT_END, CHARLES_FOOT_SIDE1, simplifyFootLine } from './charlesFootCut';
import { bridgeWalk, handrailLitWalks, vytonWalks } from './bridgeWalk';
import { MALOVANKA_PLATES, plateFloor, plateGrid, plateOutline } from '../roads/malovankaPlates';
import { deckRibbon, joinRails, PANEL_RAIL_COLOR, panelRail, type RailPiece } from './panelRail';
import { isMalovankaDeck, isMrazovkaDeck, MALOVANKA_MERGED, MALOVANKA_SLABS, malovankaDeckAxis, malovankaDeckHeights, ringDeckEnd, ringDeckSlab, ringDeckY, RING_DECK_RANGE } from '../roads/ringPortals';
import { prepareWilsonova } from './wilsonova';
import { stefanikAxis } from './stefanikProfile';
import { stefanikBanks, stefanikDirection, stefanikPiers, stefanikVaults } from './stefanikVaults';
import { STEFANIK_THICKNESS } from './stefanikDeck';
import { prepareStefanik } from './stefanikBridge';
import { applyContactShade } from '../vehicles/contactShade';
import { nightOnly } from './nightVariant';
import { applyLampLight, RAYS } from './lampLight';
import * as THREE from 'three';
import type { BaseData } from '../data/types';
import type { Terrain } from './Terrain';
import { sphereOf } from '../core/batchCulling';
import { releaseUploadedAttribute } from '../render/releaseBatch';
import { ColorBatch } from './colorBatch';
import { applySnow } from './surfaceWeather';
import { plowBridges } from './bridgeSnow';
import { ultraBridge } from './ultra/bridgeSwitch';
import { restoreRails, widenRails, type RailRange, type RailTag } from './ultra/railUltra';
import { toLocal } from '../geo/proj';
import type { GripEdge, Seg } from './Collision';
import { CERTOVKA_BRIDGE, certovkaBridgeProfile } from './certovkaBridge';
import { bankApproach, bridgeClearance, deckFrame, deckMeetsGround, dropEdge, floatingDeckHeight, floatingLanding, FLOATING_FREEBOARD, outerEdge, portWaterSide, stairFloor, stairTreads, subSeg, type DeckSeg as EdgeSeg } from './bridgeEdges';
import { solidParapetGuards } from './solidParapetData';
import { patockovaFloors, patockovaHalfWidth, patockovaProfile, patockovaRail, patockovaSteps } from './patockova';
import { addHighwayGuard, addNusleFence, isHighwayRail, isNusleRail, NUSLE_TOP } from './roadBridgeRail';
import { quayCrossing, type QuayGate } from './promenades';
import { quayApproach } from './quayApproach';
import { legiiQuay } from './legiiQuay';
import { planGangways, type Gangway, type GangwaySite } from './gangways';
import { buildJanackovoStairs } from './janackovoStairs';
import { HLAVKUV, HLAVKUV_RAMP, HLAVKUV_WALK, hlavkuvDeck, hlavkuvNorthExit, type HlavkuvArm, type HlavkuvSurvey } from './hlavkuvProfile';
import * as stvanicka from './stvanickaLavka';
import { landingAt } from './streetLevels';
import { CREST_IDS, HIGH_DECK_STAIR_HW, LINE_PIERS, MERGED_LINK, ROAD_DECK_IDS, SHARED_MEDIAN, groundCover, offMain, applyCrest, applyJoint, applyLine, crestAxis, OKRUH_IDS, highDeck, highDeckClipped, highDeckFlatEnds, highDeckSlopedCaps, highDeckMouth, highDeckParapet, highDeckSlab, highDeckWiden, RAIL_DECK_IDS, railDeckTrim, lineParapet, okruhAxis, okruhFill, okruhFilled, okruhHeight, OKRUH_PARAPET_JOINT, type HighDeck } from './highDecks';
import type { WalkRail } from './walkRailGuards';
import { storedWalkRailGuards } from './walkRailData';
import { kinkGuards, type KinkPiece } from './kinkGuards';
import { cutLanes } from './laneCuts';
import { RAIL_RAIL_OUT, longRailRuns, railDeckRuns } from './railDeckRail';
import { prepareJiraskuv } from './jiraskuvBridge';
import { JIRASKUV_STAIR_OPENING_START, jiraskuvStairs, stairOpening } from './jiraskuvStairs';
import { DECK_JOINS, joinBreak, joinDeck } from './deckJoins';
import { kampaVault } from './iprCharlesProfile';
import { KAMPA_GLSL, KAMPA_PAVING } from './kampaPaving';
import { isKampaNorth, KAMPA_NORTH, KAMPA_RAIL, kampaNorth } from './kampaNorth';
import { KAMPA_PARK, kampaParkRamp } from './kampaParkRamp';
import { FOOTBRIDGES, funicularFootbridge } from './funicularFootbridge';
import { roofTriangleHeight, type RoofPoint } from './roofCollision';
import { trojaSoffit, trojaApproach, trojaAsphalt, trojaTrack, trojaMedian } from './trojaApproach';
import { TROJA_CONCRETE, TROJA_PAVING, TROJA_STEEL, TROJA_WET, trojaFootbridges } from './trojaFootbridges';
import { coarseGeometry, withoutUndersides } from './coarseGeometry';
import { LOD_DIST, bridgeLevel } from './viewLod';
import { onPalackehoApron, PALACKEHO, PALACKEHO_APRON, PALACKEHO_FACE, PALACKEHO_FRAME } from './palackehoLayout';
import { BRIDGE_COURSE, BRIDGE_SOFFIT, buildPalackehoBridge, PALACKEHO_STONE, palackehoDeck } from './palackehoModel';
import { MANES } from './manesBridgeLayout';
import { bridgeLanes, bridgeMarkings, nearbyTracks, tramBands } from './bridgeMarkings';
import { buildManesBridge, manesDeck } from './manesBridgeModel';
import { legiiProfile, legiiStairs } from './iprLegiiProfile';
import type { LegiiBody } from './ultra/landmarks/legii';
import type { CechBody } from './ultra/landmarks/cech';
import type { PalackehoBody } from './ultra/landmarks/palackeho';
import { LEGII_PARAPET, legiiArch, legiiFacing, legiiParapet, legiiPierOutline } from './legiiFacing';
import { CECH, LEGII, HISTORIC_CROWNS, HISTORIC_DECKS, historicDeckProfile, historicLayout, prepareCech } from './historicBridgeLayout';
import { artNouveauPanel, bridgeTower, pierCrown, type BridgePiece } from './historicBridgeModels';
import { bridgeUnderdeckProfile, spanIntervals } from './bridgeUnderdeck';
import { bridgeLampCollision, type BridgeLampDesign } from './bridgeDecorationLayout';
import { CHARLES_APPROACH_WALLS, CHARLES_NORTH_TERRACE, CHARLES_STATUES, CHARLES_TOWER_SOUTH, KAMPA_STAIRS } from '../data/charlesBridge';
import { archAt, archSpans, charlesProfile, nearestOnDeck, pierStations, stairRuns, statueFrames, type DeckLine, type StairRun } from './charlesLayout';
import clipping, { type Pair } from 'polygon-clipping';
import { trimDeckFaces, type DeckSurface } from './deckSurfaceJoin';

const CELL = 16;
/** Pokračování stejného pásu přes uzel OSM ve shodné výšce (cesta → předchozí cesta). */
const DECK_PREDECESSORS = new Map([
  [995250142, 142816858], // Hlávkův most
  [172909891, 547934702], // Dienzenhoferovy sady
  [26167754, 26226911], // Barrandovský most
  [34185881, 1059173643], // rampa magistrály u Těšnova
]);
/** Opačný směr: bez něj na vnější straně lomu mezi dvěma cestami zůstane v parapetu mezera. */
const TESNOV_RAMPS = new Set([34185881, 34185883, 1059173643]);
const DECK_SUCCESSORS = new Map([[1059173643, 34185881]]);
/**
 * Napojení dvou cest nad nižší deskou (Barrandovský most): konec desky tu kryje i vnější klín lomu, jinak jím
 * chodec i auto propadnou na spodní desku. Jen povrch pro pohyb, kresby se netýká.
 */
const COVERED_JOINTS: [from: number, to: number][] = [[73227632, 983827589], [983827589, 26167731]];
/** cesty spojené v COVERED_JOINTS se pro klíny v zábraně berou jako jedna */
const jointWay = (id: number): number => {
  const next = COVERED_JOINTS.find(([from]) => from === id)?.[1];
  return next === undefined ? id : jointWay(next);
};
/**
 * Barrandovský most, klín mezi sjezdem 983827578 a vozovkou 983827591: chodec tudy propadl 9,6 m. Nakreslené
 * svodidlo se o 1,8 m prodlouží až k nakreslenému parapetu sjezdu a kolizi dostanou oba okraje klínu.
 * Body [x, z]; svodidlo: konec kolize, konec dnešní kresby, průsečík s parapetem.
 */
const BARRANDOV_GORE = {
  way: 983827591,
  height: 9.1,
  rail: [[-1052.02, 5352.62], [-1051.34, 5353.95], [-1050.52, 5355.53]],
  parapet: [[-1054.1, 5352.54], [-1052.73, 5353.6], [-1050.52, 5355.53]],
};
/** o kolik výš než spodní deska musí být povrch horní, aby se pod ni vešlo svodidlo (0,78 m, rezerva 0,1 m, deska 1,4 m) */
const UNDER_DECK_RAIL = 0.78 + 0.1 + 1.4;
/** po kolika oblastech se hrubé úrovně přidávají do dávky */
const COARSE_GROUP = 48;
/** cesty, po kterých na mostě nejezdí auta (bez asfaltového pásu) */
const WALKWAYS = new Set(['footway', 'cycleway', 'path', 'steps', 'pedestrian', 'track', 'platform']);
export type DeckSeg = EdgeSeg & {
  supportHalfWidth?: number;
  clipStartCap?: boolean;
  clipEndCap?: boolean;
  /** Přesah za koncem dílu pokračuje ve sklonu dílu, ne ve výšce konce (jinak na spádu schod až 0,4 m). */
  slopedCaps?: boolean;
  /** Jednotkový směr sousedního úseku téhož pásu na vnitřním zlomu (pro vnější klín bez přebití strmého nájezdu). */
  joinPrevUx?: number;
  joinPrevUz?: number;
  joinNextUx?: number;
  joinNextUz?: number;
  /** přesah za začátek a za konec má přednost před nižší deskou (COVERED_JOINTS) */
  coverPrev?: boolean;
  coverNext?: boolean;
  depth?: number;
  soffitAt?: (x: number, z: number) => number | null;
  floorAt?: (x: number, z: number) => number | null;
  stairAt?: (x: number, z: number) => number | null;
  /** Volné konce desky v dosahu půlkruhu: bod a směr ven `[x, z, ux, uz]` (viz `deckAt`). */
  freeEnds?: number[][];
};

/** Kus vykresleného plného parapetu: deska, odsazení od její osy, výška a polovina tloušťky. */
export type SolidParapetSpan = { span: DeckSeg; offset: number; height: number; halfWidth: number };
const NO_SEGS: readonly DeckSeg[] = [];
interface PortalBridgeMask {
  count: { value: number };
  axes: { value: THREE.Vector4[] };
  limits: { value: THREE.Vector4[] };
}
const MAX_PORTAL_CUTS = 16;
// Boky desek a zábradlí mizí jen nad vozovkou zářezu (sousední rampa by ji křížila); zábradlí na krajích mostů zůstává.
const PORTAL_BRIDGE_SHOULDER = 0.2;
// Přesah masky mostů neovlivní terén; vodorovnou mostovku řežeme jen těsně před OSM uzlem.
const PORTAL_BRIDGE_APPROACH = 32;
const PORTAL_BRIDGE_DECK_OVERLAP = 5;
const PORTAL_BRIDGE_BELOW_GROUND = 12;
/** odkud se zahazuje asfalt u ústí bez zářezu (m od začátku masky); zářez začíná vždy dřív */
const NO_LEAD_DECK_START = PORTAL_BRIDGE_APPROACH - PORTAL_BRIDGE_DECK_OVERLAP - 0.5;

/** Souvislé dílčí řezy jednoho portálu sloučíme; fragment shader má krátkou, statickou uniformní tabulku. */
export function mergePortalMaskCuts(cuts: readonly number[][]): number[][] {
  const merged: number[][] = [];
  for (const cut of cuts) {
    const previous = merged.at(-1);
    if (previous && Math.hypot(previous[2] - cut[0], previous[3] - cut[1]) < 0.02) {
      previous[2] = cut[2];
      previous[3] = cut[3];
      previous[4] = Math.max(previous[4], cut[4]);
    } else merged.push([...cut]);
  }
  return merged;
}
/** poloviční rozchod kolejí (1 435 mm) s hlavou kolejnice */
const HALF_GAUGE = 0.75;
/** na spodku trojské rampy má kolej v ulici užší rozchod (trojaApproach.ts) */
const TROJA_RAIL_END = 0.7175;
const STRAKONICKA_LINK = 26226902;
const MODRANSKA_LINK = 26226904;
const KARTOUZSKA_LINK = 36580954;
const LEGEROVA_LINK = 31776958;
/** Východní desky ulice 5. května za mosty nad Michelskou: svodidlo drží tam, kde je pod vnější hranou sráz. */
const MICHELSKA_EAST = new Set<number | undefined>([913591234, 913591235, 1058830967, 4844921]);
/** Dálniční mosty, jejichž nakreslené svodidlo zastaví chodce i auto; další přibývají po ověření napojení. */
const GUARDED_HIGHWAYS = new Set(['Barrandovský most', 'Dobříšská', '5. května', 'Jižní spojka']);
/**
 * Silniční a servisní mosty, jejichž nakreslené zábradlí zastaví chodce i auto jako zábradlí lávek (pád přes 1 m).
 * U Hlávkova (a nájezdu 40706224) a Trojského mostu jen kolize podél už nakresleného, kresba se nemění.
 */
const GUARDED_ROAD_RAILS = new Set<number | undefined>([38104801, 185761530, 30336837, 31734220, 27792986, 31929041,
  115327095, 142816858, 1080841064, 40706224, 1331094278, 173751818, 983827578, 1342128678, 1342128679, 1342128680]);
/** Okraje Barrandovského mostu (strana 1), nad kterými vede horní deska: svodidlo se tam kreslí, jen když se vejde. */
const UNDER_DECK_EDGES = new Set<number | undefined>([26226911, 26167754, 983827591]);
/** Sjezdy, jejichž lomy se kreslí společnou příčkou desky, asfaltu, čar i parapetu. */
const JOINTED_LINKS = new Set<number | undefined>([KARTOUZSKA_LINK, LEGEROVA_LINK]);
const RIBBON_LINKS = new Set([STRAKONICKA_LINK, MODRANSKA_LINK, ...JOINTED_LINKS]);
/** Mosty, jejichž lomy se na pokos neřežou: vlastní profil, chráněná díla a Barrandovský most (zvlášť). */
const OWN_JOINTS = /Karlův|Čechův|Legií|Hlávkův|Jiráskův|Štefánikův|Mánesův|Palackého|Libeňský|Barrandovský/;
const OWN_JOINT_IDS = new Set([40706224, 40706225, 172909891, 1112129284]);
/** nejvyšší sklon nájezdu na most nad vodou (12 %) */
export const RAMP_SLOPE = 0.12;

/**
 * Výšky desky mostu ve vrcholech (bez tloušťky 0,15 m). `cum` = vzdálenost vrcholů po ose, `hs` = terén ve vrcholech,
 * `land` = vrchol na souši, `wl` = hladina pod mostem (−Infinity: most nad souší), `ends` = výška ulice za prvním
 * a posledním vrcholem, pokud je to volný konec mostu na souši (null: konec ve vodě nebo navazující úsek mostu).
 * Nad běžnou vodou je deska aspoň 6,5 m nad hladinou, ve zdrži Troja 7 m; k volnému konci ale klesá nájezdem se sklonem
 * RAMP_SLOPE až na úroveň ulice: jinak končily mosty 2–3 m nad nábřežím a chodec pod most sešel do řeky.
 */
export function deckHeights(cum: number[], hs: number[], land: boolean[], wl: number, ends: [number | null, number | null], clearance = 6.5): number[] {
  const n = hs.length;
  const firstLand = land.indexOf(true), lastLand = land.lastIndexOf(true);
  const overWater = wl > -Infinity;
  // Vodní úsek Troji je skoro 10 m pod datem Staroměstského jezu; slepá mostovka bez
  // vrcholu na souši proto musí vycházet od své hladiny, nikoli od pevného y = 6 m.
  const h0 = firstLand >= 0 ? Math.max(hs[firstLand], firstLand === 0 ? ends[0] ?? -Infinity : -Infinity) : overWater ? wl + clearance : 6;
  const h1 = lastLand >= 0 ? Math.max(hs[lastLand], lastLand === n - 1 ? ends[1] ?? -Infinity : -Infinity) : h0;
  const L = cum[n - 1] || 1;
  const heights: number[] = [];
  for (let i = 0; i < n; i++) {
    let h = h0 + (h1 - h0) * (cum[i] / L);
    if (overWater) {
      let req = wl + clearance;
      if (ends[0] !== null) req = Math.min(req, ends[0] + RAMP_SLOPE * cum[i]);
      if (ends[1] !== null) req = Math.min(req, ends[1] + RAMP_SLOPE * (L - cum[i]));
      h = Math.max(h, req);
    }
    // nad souší most nesmí být pod terénem
    h = Math.max(h, hs[i] + (overWater ? 0 : 0.3));
    heights.push(h);
  }
  return heights;
}

function prism(o: [number, number][], x: number, z: number, ax: number, az: number, bot: number, top: number) {
  const shape = new THREE.Shape();
  shape.moveTo(o[0][0], o[0][1]);
  for (const [a, b] of o.slice(1)) shape.lineTo(a, b);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.5, top - bot), bevelEnabled: false });
  g.rotateX(-Math.PI / 2).rotateY(Math.atan2(-az, ax)).translate(x, bot, z);
  return g;
}

// Saská → Karlův most, OSM 237667635 a 237667636.
const SASKA_STAIR = { ax: -1014.3, az: 56.6, bx: -1013.9, bz: 42.2, hw: 0.87, steps: 26 };
const SASKA_LANDING = { x: -1013.07, z: 40.16, gapX: -1013.49, gapZ: 41.19 };

// Osy mezi dvojicemi krajních chodníků v base.bin (lokální metry). Staničení podpěr
// podle rozpětí nad plavebním kanálem, Štvanicí a hlavním tokem; podklady v docs/visuals/mosty-hlavkuv.md.
const RIVER_DECKS = [
  ...HISTORIC_DECKS.map(spec => {
    const [ax, az] = toLocal(spec.a[0], spec.a[1]), [bx, bz] = toLocal(spec.b[0], spec.b[1]);
    return { name: spec.name, ax, az, bx, bz, hw: spec.hw, supports: [], surveyArm: undefined, historic: historicLayout(spec) };
  }),
  { name: HLAVKUV, surveyArm: 0 as const, ax: 1134, az: -725, bx: 1121.8, bz: -836, hw: 15, supports: [6, 55, 104] },
  { name: HLAVKUV, surveyArm: 1 as const, ax: 1124, az: -901, bx: 1131, bz: -1109, hw: 14.8, supports: [4, 25, 46, 67, 88, 127, 169, 208] },
  { name: 'Libeňský most', ax: 2588.5, az: -1758, bx: 2916, bz: -1765.6, hw: 10.5, supports: [59, 91, 134, 181, 228, 271] },
];

/** Jediný profil pro celou šířku, nikoli výška břehu pod každým chodníkem zvlášť. */
function riverDecks(terrain: Terrain, survey: HlavkuvSurvey | null, cech: ReturnType<typeof prepareCech>) {
  return RIVER_DECKS.map(d => {
    const f = deckFrame(d.ax, d.az, d.bx, d.bz);
    if (d.surveyArm !== undefined) {
      const deck = hlavkuvDeck(d.surveyArm, d.az, f.uz, f.length, terrain.waterLevelAsl);
      return { ...d, ...f, ...deck, historic: undefined, ipr: survey?.arms[d.surveyArm] ?? null };
    }
    const bank = (x: number, z: number) => terrain.bankAt(x, z, 8) + 0.15;
    if ('historic' in d && d.historic) {
      if (d.name === CECH && cech) return { ...d, ...f, ipr: null, height: cech.height, breaks: cech.breaks };
      if (d.name === LEGII) {
        const profile = legiiProfile(terrain.waterLevelAsl, s => terrain.heightAt(d.ax + f.ux * s, d.az + f.uz * s) + 0.06);
        return { ...d, ...f, ipr: null, ...profile };
      }
      const [x, z] = [d.ax + f.ux * f.length * 0.25, d.az + f.uz * f.length * 0.25];
      return { ...d, ...f, ipr: null, ...historicDeckProfile(d.name, f.length, terrain.waterLevelAt(x, z),
        s => bank(d.ax + f.ux * s, d.az + f.uz * s)) };
    }
    const a = bank(d.ax, d.az), b = bank(d.bx, d.bz);
    let top = Math.max(a, b);
    for (let s = 4; s < f.length; s += 8) {
      const x = d.ax + f.ux * s, z = d.az + f.uz * s;
      if (terrain.isWater(x, z)) top = Math.max(top, terrain.waterLevelAt(x, z) + 7);
    }
    const height = (s: number) => Math.min(top, a + RAMP_SLOPE * Math.max(0, s), b + RAMP_SLOPE * Math.max(0, f.length - s));
    const breaks = [0, (top - a) / RAMP_SLOPE, f.length - (top - b) / RAMP_SLOPE, f.length]
      .filter(s => s >= 0 && s <= f.length).sort((a, b) => a - b);
    return { ...d, ...f, historic: undefined, height, breaks: [...new Set(breaks)], ipr: null };
  });
}

/** Společný podhled klenby. Levá a pravá pata mohou mít odlišné staničení u šikmých pilířů. */
function addRiverVault(d: ReturnType<typeof riverDecks>[number], spans: [[number, number], [number, number]],
  concrete: THREE.BufferGeometry[], soffit: THREE.BufferGeometry[], divisions = 12): void {
  const sides: number[][][] = [], normals: number[][] = [];
  for (const [k, side] of [-1, 1].entries()) {
    const [a, b] = spans[k], rise = Math.min(4.5, (b - a) * 0.14);
    const low: number[][] = [], high: number[][] = [], out: number[][] = [];
    for (let j = 0; j <= divisions; j++) {
      const s = a + (b - a) * j / divisions, h = d.height(s), arch = archAt(a, b, h - 2, rise, s);
      const x = d.ax + d.ux * s + side * d.uz * d.hw, z = d.az + d.uz * s - side * d.ux * d.hw;
      low.push([x, arch.y, z]); high.push([x, h - 1.32, z]);
      out.push([side * d.uz, 0, -side * d.ux]);
      if (k === 0) normals.push([d.ux * arch.ns, arch.ny, d.uz * arch.ns]);
    }
    concrete.push(strip(low, high, out));
    sides.push(low);
  }
  soffit.push(strip(sides[0], sides[1], normals));
}

/** Konstrukce pod deskou sdílí obrys pilířů s kolizemi a existující dávky s ostatními mosty. */
function addRoadVaults(d: ReturnType<typeof riverDecks>[number], terrain: Terrain, concrete: THREE.BufferGeometry[],
  soffit: THREE.BufferGeometry[], walls: Bridges['walls']) {
  const liben = d.name === 'Libeňský most';
  const flat = d.surveyArm === 0;
  const half = liben ? 2.2 : 1.65;
  // Libeň: hranol se zkosenými rohy. Hlávkův: zaoblené zhlaví v půdorysu.
  const shape: [number, number][] = [];
  for (const side of [-1, 1]) for (let k = 0; k <= (liben ? 3 : 6); k++) {
    const angle = k * Math.PI / (liben ? 3 : 6);
    shape.push([side * half * Math.cos(angle), side * (d.hw + 0.4 + (liben ? 2.3 : half) * Math.sin(angle))]);
  }
  // U severního konce vede 33773002 napříč pod deskou. Náhradní pilíř
  // stojí na jižní straně průchodu, kde končí i zaměřená opěra.
  const supports = d.surveyArm === 1 ? [...d.supports.slice(0, -1), d.length - 4] : d.supports;
  for (const station of supports) {
    const x = d.ax + d.ux * station, z = d.az + d.uz * station;
    const bottom = terrain.heightAt(x, z) - 1, top = d.height(station) - (flat ? 0.65 : 1.3);
    if (bottom >= top) continue;
    concrete.push(prism(shape, x, z, d.ux, d.uz, bottom, top));
    const outline = shape.map(([a, b]) => [x + a * d.ux + b * d.uz, z + a * d.uz - b * d.ux]);
    outline.forEach(([ax, az], i) => {
      const [bx, bz] = outline[(i + 1) % outline.length];
      walls.push({ ax, az, bx, bz, base: bottom, top });
    });
  }
  // Plavební rameno má i v náhradní geometrii rovný podhled.
  if (flat) {
    for (let i = 1; i < d.breaks.length; i++) {
      const a = d.breaks[i - 1], b = d.breaks[i];
      soffit.push(segmentSoffit({
        ax: d.ax + d.ux * a, az: d.az + d.uz * a,
        bx: d.ax + d.ux * b, bz: d.az + d.uz * b,
        ha: d.height(a), hb: d.height(b), hw: d.hw,
      }, 0.7));
    }
    return;
  }
  for (let i = 1; i < supports.length; i++) {
    const span: [number, number] = [supports[i - 1] + half, supports[i] - half];
    addRiverVault(d, [span, span], concrete, soffit, liben ? 12 : 9);
  }
}

/** Pilíř je jediný hranol pro vykreslení i kolizi. Spodní uzavírací plochy IPR nevstupují do světlosti pole. */
function addSurveyedVaults(d: ReturnType<typeof riverDecks>[number], arm: HlavkuvArm, concrete: THREE.BufferGeometry[],
  soffit: THREE.BufferGeometry[], walls: Bridges['walls']): void {
  const piers = arm.piers.map(({ outline, base }) => {
    const frame = outline.map(([x, z]) => [d.station(x, z), d.offset(x, z)] as [number, number]);
    const top = Math.min(...frame.map(([s]) => d.height(s))) - (arm.soffit.length ? 0.55 : 1.35);
    concrete.push(prism(frame, d.ax, d.az, d.ux, d.uz, base, top));
    outline.forEach(([ax, az], i) => {
      const [bx, bz] = outline[(i + 1) % outline.length];
      walls.push({ ax, az, bx, bz, base, top });
    });
    const stations = [-1, 1].map(side => frame.filter(([, o]) => side * o > 0).map(([s]) => s));
    return stations.map(s => [Math.min(...s), Math.max(...s)]);
  });
  if (arm.soffit.length) {
    const pos = arm.soffit.flatMap(f => f.points.flat());
    const mesh = new THREE.BufferGeometry();
    mesh.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    mesh.computeVertexNormals();
    soffit.push(mesh);
    return;
  }
  // Podhled severního zaměření uzavírá zjednodušený plášť. Klenby zachovají tvar a opírají se o ověřené pilíře.
  for (let i = 1; i < piers.length; i++) {
    addRiverVault(d, [[piers[i - 1][0][1], piers[i][0][0]], [piers[i - 1][1][1], piers[i][1][0]]], concrete, soffit);
  }
}

/** Paired bank abutments support the two deck edges while preserving a clear central footway. */
function addBankAbutments(d: Pick<ReturnType<typeof riverDecks>[number], 'name' | 'surveyArm' | 'ax' | 'az' | 'ux' | 'uz' | 'hw' | 'length' | 'height'>,
  terrain: Terrain,
  concrete: THREE.BufferGeometry[], walls: Bridges['walls']): void {
  if (d.name !== HLAVKUV) return;
  for (const station of [0, d.length]) {
    // Severní konec už podpírá krajní pilíř. Další dvojice blokovala pěšinu napříč pod mostem.
    if (d.surveyArm === 1 && station === d.length) continue;
    const [cx, cz] = [d.ax + d.ux * station, d.az + d.uz * station];
    if (terrain.isWater(cx, cz)) continue;
    for (const side of [-1, 1]) {
      const offset = side * Math.max(0, d.hw - 2.2);
      const x = cx + d.uz * offset, z = cz - d.ux * offset;
      const bottom = terrain.heightAt(x, z) - 0.25, top = d.height(station) - 1.35;
      if (top - bottom < 0.8) continue;
      const shape: [number, number][] = [[-1.8, -1.05], [1.8, -1.05], [1.8, 1.05], [-1.8, 1.05]];
      concrete.push(prism(shape, x, z, d.ux, d.uz, bottom, top));
      const outline = shape.map(([a, b]) => [x + a * d.ux + b * d.uz, z + a * d.uz - b * d.ux]);
      for (let i = 0; i < outline.length; i++) {
        const [ax, az] = outline[i], [bx, bz] = outline[(i + 1) % outline.length];
        walls.push({ ax, az, bx, bz, base: bottom, top });
      }
    }
  }
}

const at0 = (d: { ax: number; az: number; ux: number; uz: number }, s: number): [number, number] => [d.ax + s * d.ux, d.az + s * d.uz];
/** Samostatné konstrukce: ploché kamenné klenby a tři nýtované ocelové oblouky. */
function historicVaults(d: ReturnType<typeof riverDecks>[number], layout: NonNullable<ReturnType<typeof riverDecks>[number]['historic']>,
  terrain: Terrain, out: BridgePiece[], walls: Bridges['walls'], navigation: Bridges['navigationWalls']): { cech: CechBody } | { legii: LegiiBody } {
  const cech = d.name === CECH, from = out.length;
  const body: CechBody = { origin: [d.ax, d.az], u: [d.ux, d.uz], hw: d.hw, breaks: d.breaks, heights: d.breaks.map(s => d.height(s)), spans: [], piers: [], water: terrain.waterLevelAt(...at0(d, d.length / 2)) };
  const legii: LegiiBody = { ...body, spans: [], piers: [] };
  const half = cech ? 2.65 : 2.4;
  const at = (s: number, o: number, y: number) => [d.ax + s * d.ux + o * d.uz, y, d.az + s * d.uz - o * d.ux];
  const add = (geo: THREE.BufferGeometry, color: string, far = true) => out.push({ geo, color, far });
  const stone = '#6e655a', metal = '#547465', rim = '#3d5d52';
  const facing = cech ? null : legiiFacing(d, strip);
  const supports = [0, ...layout.piers, d.length];
  for (const [i, s] of supports.entries()) {
    const [x, , z] = at(s, 0, 0);
    const y = d.height(s) - (cech ? 0.55 : 1.35);
    const bottom = terrain.heightAt(x, z) - 0.25;
    if (bottom >= y) continue;
    const h = i === 0 || i === supports.length - 1 ? 2.7 : half;
    const head = layout.heads[i - 1];
    const left = head ? d.offset(head.hydra.x, head.hydra.z) - 0.25 : -d.hw - 0.3;
    const right = head ? d.offset(head.guardian.x, head.guardian.z) + 0.25 : d.hw + 0.3;
    const shape: [number, number][] = facing ? legiiPierOutline(h, d.hw) : [[-h, left], [-h / 2, left - 1.1], [h / 2, left - 1.1], [h, left],
      [h, right], [h / 2, right + 1.1], [-h / 2, right + 1.1], [-h, right]];
    if (facing) {
      // Tmavá žula od dna, nad ní růžový polosloup po římsu a nad řekou arkýř.
      // Na krátkém nájezdu drží pod nižším koncem, jinak by blok vyčníval nad vozovku.
      const cap = Math.min(d.height(s - h), d.height(s), d.height(s + h)) - 0.45, foot = Math.max(bottom + 0.5, Math.round((cap - 2.3) / BRIDGE_COURSE) * BRIDGE_COURSE);
      add(prism(shape, x, z, d.ux, d.uz, bottom, foot), PALACKEHO_STONE.granite);
      add(prism(shape, x, z, d.ux, d.uz, foot, cap), PALACKEHO_STONE.pink);
      const river = terrain.isWater(x, z);
      if (river) facing.bay(s, h - 0.12);
      legii.piers.push({ s, half: h, bottom, foot, top: cap, river });
    } else {
      add(prism(shape, x, z, d.ux, d.uz, bottom, y), stone);
      body.piers.push({ s, half: h, bottom, top: y, left, right, river: !!head });
    }
    for (let j = 0; j < shape.length; j++) {
      const [a, b] = shape[j], [c, e] = shape[(j + 1) % shape.length];
      const [ax, , az] = at(s + a, b, 0), [bx, , bz] = at(s + c, e, 0);
      const wall = { ax, az, bx, bz, base: bottom, top: y };
      walls.push(wall);
      navigation.push(wall);
    }
  }
  for (let i = 1; i < supports.length; i++) {
    const a = supports[i - 1] + half, b = supports[i] - half;
    const mid = (a + b) / 2;
    const [cx, , cz] = at(mid, 0, 0);
    const target = HISTORIC_CROWNS[cech ? CECH : LEGII][i - 1];
    const floor = target !== null ? terrain.waterLevelAt(cx, cz) : terrain.heightAt(cx, cz);
    // V prvním poli Legií nechat pod deskou tloušťky 1,4 m průchod pro lodě #480.
    const cover = cech ? 0.86 : i === 1 ? 1.45 : 1.65;
    const crown = target === null ? d.height(mid) - 2.05 : floor + target;
    const rise = Math.min(cech ? 3.2 : i === 1 ? 2.8 : Math.min(3.9, (b - a) * 0.105), Math.max(1, crown - floor - 0.6));
    const parts = cech ? 16 : 12;
    const rows = Array.from({ length: parts + 1 }, (_, j) => {
      const s = a + (b - a) * j / parts, arch = legiiArch(a, b, crown, rise, !cech && i !== 4 && i !== 5, s, j / parts);
      // Na krátkém nájezdu se pouze patka přizpůsobí desce, nikoli celý oblouk nejnižšímu bodu pole.
      return { ...arch, y: Math.min(arch.y, d.height(s) - cover) };
    });
    const row = (o: number, dy: number) => rows.map(q => at(q.s, o, q.y + dy));
    body.spans.push({ a, b, crown, rise, cover });
    legii.spans.push({ a, b, crown, rise, cover, flat: i !== 4 && i !== 5 });
    const lowLeft = row(d.hw, 0), lowRight = row(-d.hw, 0);
    // Líc Legií předstupuje o 12 cm, podhled sahá až k němu.
    add(strip(facing ? row(d.hw + 0.12, 0) : lowLeft, facing ? row(-d.hw - 0.12, 0) : lowRight, rows.map(q => [d.ux * q.ns, q.ny, d.uz * q.ns])), cech ? '#405b4e' : BRIDGE_SOFFIT);
    for (const side of [-1, 1]) {
      const o = side * d.hw;
      const n = rows.map(() => [side * d.uz, 0, -side * d.ux]);
      const low = side > 0 ? lowLeft : lowRight;
      // Lodní kolize používá stejná čela jako síť klenby. Pro každý díl bereme nižší konec
      // (bezpečná aproximace); uzavřená pole mají stejnou bariéru bez ohledu na výšku lodě.
      for (let j = 1; j < low.length; j++) {
        const [ax, ya, az] = low[j - 1], [bx, yb, bz] = low[j];
        navigation.push({ ax, az, bx, bz, base: target === null ? -Infinity : Math.min(ya, yb), top: Infinity });
      }
      if (cech) {
        add(strip(low, rows.map(q => at(q.s, o, q.y + 0.64)), n), metal);
        const points = rows.slice(0, -1).map((q, k) => {
          const next = rows[k + 1];
          const from = k % 2 === 0 ? q : next, to = from === q ? next : q;
          return [at(from.s, o, from.y + 0.53), at(to.s, o, d.height(to.s) - 0.57)];
        });
        for (const [from, to] of points) {
          const [sx, sy, sz] = from, [ex, ey, ez] = to;
          const norm = [[side * d.uz, 0, -side * d.ux], [side * d.uz, 0, -side * d.ux]];
          add(strip([[sx, sy, sz], [ex, ey, ez]], [[sx, sy + 0.15, sz], [ex, ey + 0.15, ez]], norm), metal, false);
        }
        const cornice = rows.map(q => at(q.s, o, d.height(q.s) - 0.82));
        add(strip(cornice, rows.map(q => at(q.s, o, d.height(q.s) - 0.57)), n), rim);
      }
    }
    facing?.vault(rows);
  }
  if (facing) {
    facing.cornice(0, d.length);
    for (const { geo } of [...out.slice(from), ...facing.pieces.filter(p => !p.keep)]) bodyPart(geo, 'legii');
    out.push(...facing.pieces);
    return { legii };
  }
  for (const { geo } of out.slice(from)) bodyPart(geo, 'cech');
  return { cech: body };
}

type ProfileRouteItem = { p: ArrayLike<number>; w: number; name?: string; rail: boolean };
type ProfileAxis = {
  ox: number; oz: number; ux: number; uz: number; min: number; max: number;
  width: number;
  at(s: number, offset?: number): [number, number];
};

/** Stopa podpěry držená souběžně s vykreslením a kolizí pro kontrolu profilu mostu. */
export type BridgeSupportAudit = {
  bridge: string;
  source: 'profile' | 'generic';
  x: number; z: number; bottom: number; top: number; halfWidth: number;
};

function profileAxis(items: ProfileRouteItem[], name: string, terrain: Terrain, width: number): ProfileAxis | null {
  let best: { ax: number; az: number; bx: number; bz: number; length: number } | null = null;
  const named = items.filter((it) => it.name === name && !it.rail);
  for (const it of named) for (let i = 0; i + 3 < it.p.length; i += 2) {
    const ax = it.p[i], az = it.p[i + 1], bx = it.p[i + 2], bz = it.p[i + 3];
    const length = Math.hypot(bx - ax, bz - az);
    if (length <= (best?.length ?? 0) || !terrain.isWater((ax + bx) / 2, (az + bz) / 2)) continue;
    best = { ax, az, bx, bz, length };
  }
  if (!best) return null;
  const ux = (best.bx - best.ax) / best.length, uz = (best.bz - best.az) / best.length;
  let min = Infinity, max = -Infinity;
  for (const it of named) for (let i = 0; i + 1 < it.p.length; i += 2) {
    const s = (it.p[i] - best.ax) * ux + (it.p[i + 1] - best.az) * uz;
    min = Math.min(min, s); max = Math.max(max, s);
  }
  return {
    ox: best.ax, oz: best.az, ux, uz, min, max, width,
    at: (s, offset = 0) => [best!.ax + ux * s + uz * offset, best!.az + uz * s - ux * offset],
  };
}

function profileDeckAt(axis: ProfileAxis, station: number, halfWidth: number,
  deckAt: (x: number, z: number) => number | null): number | null {
  const values: number[] = [];
  for (const offset of [0, -halfWidth * 0.35, halfWidth * 0.35, -halfWidth * 0.68, halfWidth * 0.68,
    -halfWidth * 0.95, halfWidth * 0.95]) {
    const [x, z] = axis.at(station, offset), h = deckAt(x, z);
    if (h !== null && Number.isFinite(h)) values.push(h);
  }
  return values.length ? Math.max(...values) : null;
}

function profileSoffitAt(axis: ProfileAxis, station: number, halfWidth: number,
  deckAt: (x: number, z: number) => number | null): number | null {
  const values: number[] = [];
  for (const offset of [0, -halfWidth * 0.35, halfWidth * 0.35, -halfWidth * 0.68, halfWidth * 0.68,
    -halfWidth * 0.95, halfWidth * 0.95]) {
    const [x, z] = axis.at(station, offset), h = deckAt(x, z);
    if (h !== null && Number.isFinite(h)) values.push(h);
  }
  return values.length ? Math.min(...values) - 1.42 : null;
}

function profileSupportOwner(x: number, z: number, terrain: Terrain,
  profiles: { name: string; profile: NonNullable<ReturnType<typeof bridgeUnderdeckProfile>>; axis: ProfileAxis }[]): string | null {
  if (!terrain.isWater(x, z)) return null;
  for (const { name, profile, axis } of profiles) {
    const dx = x - axis.ox, dz = z - axis.oz;
    const station = dx * axis.ux + dz * axis.uz;
    const offset = dx * axis.uz - dz * axis.ux;
    if (station >= axis.min - 5 && station <= axis.max + 5 &&
        Math.abs(offset) <= (profile.deckWidth ?? axis.width) / 2 + 12) return name;
  }
  return null;
}

function addProfiledArches(axis: ProfileAxis, name: string, terrain: Terrain, deckAt: (x: number, z: number) => number | null,
  pieces: BridgePiece[], supportAudit: BridgeSupportAudit[],
  walls: Bridges['walls'], navigation: Bridges['navigationWalls']): void {
  const profile = bridgeUnderdeckProfile(name), spans = profile?.spans;
  if (!profile || !spans?.length) return;
  const physicalLength = Math.min(profile.bridgeLength ?? axis.max - axis.min, axis.max - axis.min);
  const physicalStart = axis.min + ((axis.max - axis.min) - physicalLength) / 2;
  const intervals = spanIntervals(physicalLength, spans).map(([a, b]) => [physicalStart + a, physicalStart + b] as const);
  const halfWidth = (profile.deckWidth ?? axis.width) / 2;
  const supportHalf = name === 'Jiráskův most' ? 2.3 : 1.65;
  const stone = profile.structure === 'stone-arch' ? '#81786d' : '#85827b';
  const addPiece = (geo: THREE.BufferGeometry, color: string) => pieces.push({ geo, color, far: false });
  const at = (s: number, o: number, y: number) => {
    const [x, z] = axis.at(s, o);
    return [x, y, z];
  };
  const supports = new Set<number>();

  for (const [a, b] of intervals) {
    const mid = (a + b) / 2, [mx, mz] = axis.at(mid), water = terrain.isWater(mx, mz);
    const waterLevel = terrain.waterLevelAt(mx, mz), floor = water ? waterLevel : terrain.heightAt(mx, mz);
    const da = profileDeckAt(axis, a + 0.25, halfWidth, deckAt), db = profileDeckAt(axis, b - 0.25, halfWidth, deckAt);
    const dm = profileDeckAt(axis, mid, halfWidth, deckAt);
    if (da === null || db === null || dm === null) continue;
    const crown = water ? Math.min(dm - 1.5, waterLevel + 7.1) : dm - 1.55;
    const rise = Math.min(profile.structure === 'stone-arch' ? 3.0 : 3.6, (b - a) * 0.12, crown - floor - 0.75);
    if (!Number.isFinite(rise) || rise < 0.8) continue;
    const divisions = Math.max(12, Math.ceil((b - a) / 2.5));
    const rows = Array.from({ length: divisions + 1 }, (_, i) => {
      const s = a + (b - a) * i / divisions, deck = profileDeckAt(axis, s, halfWidth, deckAt) ?? dm;
      const arch = archAt(a, b, crown, rise, s);
      return { s, y: Math.min(arch.y, deck - 1.42), ns: arch.ns, ny: arch.ny, deck };
    });
    const left = rows.map((r) => at(r.s, halfWidth, r.y));
    const right = rows.map((r) => at(r.s, -halfWidth, r.y));
    const archNormals = rows.map((r) => [axis.ux * r.ns, r.ny, axis.uz * r.ns]);
    addPiece(strip(left, right, archNormals), profile.structure === 'stone-arch' ? '#c1b9ab' : '#c1c0b9');
    for (const side of [-1, 1]) {
      const low = side > 0 ? left : right, sideNormal = rows.map(() => [side * axis.uz, 0, -side * axis.ux]);
      const high = rows.map((r) => at(r.s, side * halfWidth, Math.max(r.y + 0.08, r.deck - 1.42)));
      addPiece(strip(low, high, sideNormal), stone);
      if (water) for (let i = 1; i < rows.length; i++) {
        navigation.push({ ax: low[i - 1][0], az: low[i - 1][2], bx: low[i][0], bz: low[i][2],
          base: Math.min(rows[i - 1].y, rows[i].y), top: Infinity });
      }
    }
    supports.add(Math.round(a * 1000) / 1000);
    supports.add(Math.round(b * 1000) / 1000);
  }

  const allEnds = [...supports].sort((a, b) => a - b);
  for (const station of allEnds.slice(1, -1)) {
    const [x, z] = axis.at(station), top = profileSoffitAt(axis, station, halfWidth, deckAt);
    if (top === null) continue;
    const bottom = terrain.heightAt(x, z) - 0.25;
    if (top - bottom < 0.8) continue;
    // Zhlaví nemá doložený výčnělek přes vnější líc; obě strany proto lícují s profilem mostovky.
    // Čela jsou zkosená jen po ose mostu, stejný půdorys řídí síť i obě kolizní mřížky.
    const shape: [number, number][] = [
      [-supportHalf, -halfWidth + 1], [-supportHalf * 0.55, -halfWidth],
      [supportHalf * 0.55, -halfWidth], [supportHalf, -halfWidth + 1],
      [supportHalf, halfWidth - 1], [supportHalf * 0.55, halfWidth],
      [-supportHalf * 0.55, halfWidth], [-supportHalf, halfWidth - 1],
    ];
    const geo = prism(shape, x, z, axis.ux, axis.uz, bottom, top);
    // Near-only detail keeps the shared far LOD and draw-call budget unchanged.
    addPiece(geo, stone);
    supportAudit.push({ bridge: name, source: 'profile', x, z, bottom, top, halfWidth });
    const outline = shape.map(([along, across]) => [x + along * axis.ux + across * axis.uz,
      z + along * axis.uz - across * axis.ux]);
    for (let i = 0; i < outline.length; i++) {
      const [ax, az] = outline[i], [bx, bz] = outline[(i + 1) % outline.length];
      const wall = { ax, az, bx, bz, base: bottom, top };
      walls.push(wall); navigation.push(wall);
    }
  }
}

function addStefanikVaults(terrain: Terrain, deckAt: (x: number, z: number) => number | null,
  piers: THREE.BufferGeometry[], pieces: BridgePiece[], supportAudit: BridgeSupportAudit[],
  walls: Bridges['walls'], navigation: Bridges['navigationWalls']): void {
  // Silueta oblouků musí zůstat i při pohledu z protějšího břehu.
  for (const geo of stefanikVaults(deckAt)) pieces.push({ geo, color: '#888983', far: true });
  const { ux, uz } = stefanikDirection;
  const halfWidth = 11.2, halfPier = 2.25;
  const support = (station: number, shape: [number, number][], bottom: number, top: number) => {
    const [x, z] = stefanikAxis.point(station, 0);
    piers.push(prism(shape, x, z, ux, uz, bottom, top));
    const outline = shape.map(([s, u]) => stefanikAxis.point(station + s, -u));
    for (const [j, [ax, az]] of outline.entries()) {
      const [bx, bz] = outline[(j + 1) % outline.length];
      const wall = { ax, az, bx, bz, base: bottom, top };
      walls.push(wall); navigation.push(wall);
    }
  };
  // Odhad tloušťky opěr 1 m. Na jihu zůstává mezi cyklostezkou a náplavkou.
  for (const station of stefanikBanks) {
    const [x, z] = stefanikAxis.point(station, 0), h = deckAt(x, z);
    if (h === null) continue;
    const top = h - STEFANIK_THICKNESS + 0.06;
    const bottom = Math.min(...[-halfWidth, 0, halfWidth].map(u => terrain.heightAt(...stefanikAxis.point(station, u)))) - 0.25;
    support(station, [[-0.5, -halfWidth], [0.5, -halfWidth], [0.5, halfWidth], [-0.5, halfWidth]], bottom, top);
    if (station === stefanikBanks[0]) {
      piers.push(prism([[0, -halfWidth], [4, -halfWidth], [4, halfWidth], [0, halfWidth]], x, z, ux, uz, top - 3.1, top));
    }
  }
  for (const station of stefanikPiers) {
    const [x, z] = stefanikAxis.point(station, 0), h = deckAt(x, z);
    if (h === null || !terrain.isWater(x, z)) continue;
    const top = h - STEFANIK_THICKNESS - 0.02, bottom = terrain.heightAt(x, z) - 0.25;
    const shape: [number, number][] = [
      [-halfPier, -halfWidth + 1], [-halfPier * 0.68, -halfWidth],
      [halfPier * 0.68, -halfWidth], [halfPier, -halfWidth + 1],
      [halfPier, halfWidth - 1], [halfPier * 0.68, halfWidth],
      [-halfPier * 0.68, halfWidth], [-halfPier, halfWidth - 1],
    ];
    support(station, shape, bottom, top);
    supportAudit.push({ bridge: 'Štefánikův most', source: 'profile', x, z, bottom, top, halfWidth });
  }
}

const PARAPET_CONCRETE = '#a29d93';
/** podíl vrcholů a indexů hrubších úrovní ke vzdáleným dílům, s rezervou (`reserveCoarse`) */
const COARSE_VERTICES = 0.5, COARSE_INDICES = 0.65;

/** Mosty: deska podle cest s bridge=yes, výška interpolovaná mezi předmostími. */
export class Bridges {
  private readonly tramRamps: ((x: number, z: number) => number | null)[] = [];
  trojaTramAt(x: number, z: number): number | null {
    for (const floor of this.tramRamps) {
      const y = floor(x, z);
      if (y !== null) return y;
    }
    return null;
  }

  /** Horní líce nájezdů připojené k vozovce při načtení dlaždice. */
  readonly roadBands = new Map<string, { quad: number; geo: ReturnType<typeof trojaAsphalt> }[]>();
  /** Shared bridge-deck material: rain uses the existing batched draw call. */
  readonly weatherMaterial: THREE.MeshStandardMaterial;
  /** Vnější hrany parapetů pro zachycení rukama. Kolize vede středem zdi. */
  readonly parapets: GripEdge[] = [];
  /** Oddělené od zdí, ze kterých se hledají pilíře v řece. */
  readonly deckGuards: Seg[] = [];
  private readonly poleFree: HighDeck[] = [];
  /** Zvednuté silniční desky (výška z DMP). */
  private readonly raised: Pick<HighDeck, 'p' | 'hw'>[] = [];
  /** Leží bod pod některou zvednutou deskou? */
  underRaisedDeck(x: number, z: number): boolean {
    return this.raised.some(({ p, hw }) => p.some((_, k) => {
      if (k < 2 || k % 2) return false;
      const ax = p[k - 2], az = p[k - 1], dx = p[k] - ax, dz = p[k + 1] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(x - ax - dx * t, z - az - dz * t) < hw;
    }));
  }
  /** Leží bod na lávce, kam sloup nepatří? */
  noPoleAt(x: number, z: number): boolean {
    return this.poleFree.some(({ p, hw }) => p.some((_, k) => {
      if (k < 2 || k % 2) return false;
      const ax = p[k - 2], az = p[k - 1], dx = p[k] - ax, dz = p[k + 1] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(x - ax - dx * t, z - az - dz * t) < hw + .6;
    }));
  }
  /** Místa vedle úzké lávky nejblíž bodu, na obou stranách; nejdřív ta, na kterou bod leží. */
  besideDeck(x: number, z: number): [number, number][] {
    let best: { d: number; px: number; pz: number; nx: number; nz: number; off: number } | undefined;
    for (const { p, hw } of this.poleFree) for (let k = 2; k < p.length; k += 2) {
      const ax = p[k - 2], az = p[k - 1], dx = p[k] - ax, dz = p[k + 1] - az, length = Math.hypot(dx, dz);
      if (length < 1e-3) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (length * length)));
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
      const side = (x - px) * dz - (z - pz) * dx < 0 ? -1 : 1;
      if (d < hw + .6 && (!best || d < best.d)) best = { d, px, pz, nx: side * dz / length, nz: -side * dx / length, off: hw + .9 };
    }
    return best ? [1, -1].map((k) => [best.px + best.nx * best.off * k, best.pz + best.nz * best.off * k]) : [];
  }
  /** Vykreslené plné parapety. Z nich generátor počítá pevné zábrany (solidParapets.ts). */
  readonly solidParapetSpans: SolidParapetSpan[] = [];
  /** Vykreslená zábradlí lávek a schodů a z nich vzniklé zábrany; čte je nástroj na výjimky a test. */
  walkRails: readonly WalkRail[] = [];
  /** uzávěry klínů v lomech zábran (kinkGuards.ts) */
  kinkGuards: readonly ReturnType<typeof kinkGuards>[number][] = [];
  walkGuards: readonly Seg[] = [];
  private parapet(s: DeckSeg, offset: number, height: number): void {
    const dx = s.bx - s.ax, dz = s.bz - s.az, scale = offset / (Math.hypot(dx, dz) || 1);
    this.parapets.push({ ax: s.ax + dz*scale, az: s.az - dx*scale, bx: s.bx + dz*scale, bz: s.bz - dx*scale,
      base: Math.min(s.ha, s.hb), top: s.ha + height, topB: s.hb + height, id: -1 });
  }
  /** Kolize i úchop patří jen k vykreslenému dílu po vyříznutí schodů a napojení. */
  private charlesGuard(s: DeckSeg, offset: number): void {
    const height = 1.24, face = Math.sign(offset) * 0.3;
    if (s.ax === s.bx && s.az === s.bz) return;
    this.parapet(s, offset + face, height);
    const { ux, uz } = deckFrame(s.ax, s.az, s.bx, s.bz);
    this.deckGuards.push({
      ax: s.ax + uz * offset, az: s.az - ux * offset, bx: s.bx + uz * offset, bz: s.bz - ux * offset,
      base: s.ha, endBase: s.hb, top: s.ha + height, topB: s.hb + height, id: -1, deckGuard: true,
    });
  }
  readonly group = new THREE.Group();
  private readonly portalMask: PortalBridgeMask = {
    count: { value: 0 },
    axes: { value: Array.from({ length: MAX_PORTAL_CUTS }, () => new THREE.Vector4()) },
    limits: { value: Array.from({ length: MAX_PORTAL_CUTS }, () => new THREE.Vector4()) },
  };
  private grid = new Map<number, DeckSeg[]>();
  private readonly islandApproachFloor?: (x: number, z: number) => number | null;
  private readonly legiiApproachFloor?: (x: number, z: number) => number | undefined;
  private readonly roadWidths: Float32Array;
  private plynojemWalk = -1;
  readonly prubezna?: ReturnType<typeof stationDeck>;
  private minX: number; private minZ: number; private nx: number;
  /** polylines mostů (pro ostatní systémy, např. Karlův most) */
  readonly named: { name: string; pts: ArrayLike<number>; heights: number[]; hw: number }[] = [];
  /** Karlův most: počet oblouků a pilířů (skutečnost 16 a 15) */
  charlesArches = 0;
  charlesPiers = 0;
  /** schodiště z Karlova mostu na Kampu: ramena, podesty a nástup (testy) */
  readonly kampaStairs: StairRun[] = [];
  /** stěny pro kolizi (pilíře na souši, schodiště na Kampu), přidá Collision */
  /** `ramp` = opěra pod nájezdem zvednuté desky. */
  readonly walls: { ax: number; az: number; bx: number; bz: number; base: number; top: number; ramp?: boolean }[] = [];
  /** Plné hmoty pod mosty (násep), do kterých se nedá ani přemístit. */
  readonly solids: { p: number[]; bottom: number; top: number }[] = [];
  /** konec parapetu a roh nástupu ke Kampě; kolize klínu zůstává v closeKampaWedge */
  private kampaLandingJoins: { kx: number; kz: number; px: number; pz: number; y: number }[] = [];
  /** trojúhelníky zábradlí schodů na Kampu, zblízka a zdálky */
  kampaRailTriangles = { close: 0, far: 0 };
  /** čáry nakresleného zábradlí schodů na Kampu (test) */
  readonly kampaRailLines: { ax: number; az: number; bx: number; bz: number; ha: number; hb: number }[] = [];
  /** kamenné sloupky zábradlí schodů na Kampu (test) */
  readonly kampaRailPosts: { x: number; z: number; y: number }[] = [];
  /** trojúhelníky kvádrů schodiště na Kampu (test rozpočtu) */
  kampaStairTriangles = 0;

  /** Statická čela kleneb a půdorysy pilířů pro lodě (oddělená mřížka Collision). */
  readonly navigationWalls: Bridges['walls'] = [];

  /** Podpěry vzniklé z profilu a obecného rozmístění; slouží také k ověření, že se na mostě nesčítají. */
  readonly supportAudit: BridgeSupportAudit[] = [];

  /** Čechův and Legií candelabra: geometry in the landmark-controlled bridge batch, light in StreetLamps. */
  readonly historicLamps: { design: Exclude<BridgeLampDesign, 'manes'>; x: number; z: number; y: number; yaw: number; head: number; layerBaseY?: number }[] = [];

  /** paty lamp v arkýřích Palackého mostu; stožár i světlo kreslí StreetLamps */
  readonly vytonLamps: ReturnType<typeof vytonLights> = [];
  /** tlumená noční světla v madlech Trojské lávky (bez stožáru a záře, jen lampLight) */
  readonly footbridgeLamps: { x: number; z: number; y: number; h: number; power: number; fan: Float32Array; color: readonly [number, number, number] }[] = [];
  readonly palackehoLamps: ReturnType<typeof buildPalackehoBridge>['lamps'] = [];
  readonly manesLamps: ReturnType<typeof buildManesBridge>['lamps'] = [];

  readonly cech: ReturnType<typeof prepareCech>;
  readonly stefanik: ReturnType<typeof prepareStefanik>;
  readonly jiraskuvStairs: ReturnType<typeof jiraskuvStairs>;
  private readonly jiraskuvRoadDeck?: Pick<NonNullable<ReturnType<typeof prepareJiraskuv>>, 'ids' | 'deckAt'>;

  stefanikDeckAt(x: number, z: number): number | null {
    if (!this.stefanik || x < 280 || x > 490 || z < -930 || z > -570) return null;
    return this.stefanik.deckAt(x, z);
  }

  /** Plné nástupy v koruně nábřeží, pod nimiž v terénu není průchod. */
  quayApproachAt(x: number, z: number): number | undefined {
    if (x >= -546 && x <= -537 && z >= 855.5 && z <= 864) return this.islandApproachFloor?.(x, z) ?? undefined;
    if (x >= -604.7 && x <= -598.6 && z >= 666.7 && z <= 672) return this.legiiApproachFloor?.(x, z);
    return undefined;
  }

  constructor(world: BaseData, terrain: Terrain, hlavkuv: HlavkuvSurvey | null = null) {
    this.minX = world.bbox.minX - 2000; this.minZ = world.bbox.minZ - 2000;
    this.nx = Math.ceil((world.bbox.maxX - world.bbox.minX + 4000) / CELL) + 1;
    const deckMat = new THREE.MeshStandardMaterial({ color: '#8a8378', roughness: 0.9 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: '#6e655a', roughness: 0.95 });
    const railMat = new THREE.MeshStandardMaterial({ color: '#3b3a38', roughness: 0.6, metalness: 0.3 });
    // klenáky oblouků Karlova mostu: tmavší pás pískovce na čele oblouku
    const ringMat = new THREE.MeshStandardMaterial({ color: '#5a5249', roughness: 0.95 });
    // podhled kleneb a mostovek: vlastní barva vrcholů, podle které mu shader dávky ubere světlo oblohy a přidá slabý
    // odraz od hladiny (bridgeMaterial); jedna dávka mostů zůstává bez dalšího materiálu
    const soffitMat = new THREE.MeshStandardMaterial({ color: BRIDGE_SOFFIT, roughness: 0.96 });
    // Karlův most: dlažba mostovky z žulových kostek (vzor v shaderu dávky, bridgeMaterial) a světlejší krycí desky
    // parapetů; barva podle fotografií (Wikimedia Commons: Charles Bridge Covid.jpg, Karlův-most-v-půl-deváté-ráno2010a.jpg)
    const pavingMat = new THREE.MeshStandardMaterial({ color: CHARLES_PAVING, roughness: 0.9 });
    const asphaltMat = new THREE.MeshStandardMaterial({ color: '#48484a', roughness: 0.95 });
    const trackMat = new THREE.MeshStandardMaterial({ color: '#77767a', roughness: 0.5 });
    const copingMat = new THREE.MeshStandardMaterial({ color: '#8a7f70', roughness: 0.9 });
    const items: { id: number; p: ArrayLike<number>; w: number; name?: string; rail: boolean; tram?: boolean; steps?: boolean; road?: number; clipStartCap?: boolean; layer?: number }[] = [];
    // Karlův most: 10 m mezi vnějšími líci parapetů (prague.eu 9,5 m mostovka; lucerny z OSM stojí 4,9 m od osy)
    const troja = trojaFootbridges(world.bridges, terrain);
    for (const r of world.bridges) if (r.bridge && r.id !== 1327951157 && !r.tunnel && !troja.ids.has(r.id) && !FOOTBRIDGES.some((f) => f.id === r.id) && r.id !== MALOVANKA_MERGED) items.push({ id: r.id, p: r.p,
      // Samostatný chodník vede vedle nájezdu; přidaný pás by ho po zvednutí vozovky překryl.
      // Bubenská 628818165 je podle OSM bez chodníků. Přidaný pás překrýval souběžnou pěšinu.
      // Sjezd na Kartouzskou 36580954 nemá chodníky a přidaný pás zasahoval přes metr do pruhu vedlejší ulice.
      // Rampy magistrály u Těšnova 34185881, 34185883 a 1059173643 mají v OSM sidewalk:both=no. Přidaný pás
      // zasahoval nad pěšinu 172857870 a postava z ní vyskočila na desku.
      // Ramena 142816864 a 144074230 u Vltavské jdou rovnoběžně 3,06 m od sebe, proto hw ≤ 1,50 m.
      w: r.name === 'Karlův most' ? CHARLES_HW * 2 : r.id === 1112129284 || r.id === 172909891 || r.id === 628818165 || r.id === 36580954 || TESNOV_RAMPS.has(r.id) ? r.w
        : r.id === 142816864 || r.id === 144074230 ? Math.min(r.w + 2 * bridgeWalk(r.w), 3)
        : r.w + 2 * bridgeWalk(r.w),
      name: r.name, rail: false, steps: r.t === 'steps', road: WALKWAYS.has(r.t) ? undefined : r.w, layer: r.layer,
      // Lávka u botelu má na straně Hořejšího nábřeží rovné čelo u rampy.
      // Za čelem je dlažba rampy výš než mostovka, přesah kolize by stáhl chodce pod ni.
      clipStartCap: r.id === 270466303,
    });
    if (items.some(r => r.id === 84631520)) for (const flight of patockovaSteps) {
      items.push({ ...flight, w: 1.5, rail: false, steps: true });
    }
    for (const { id, like, p } of MALOVANKA_SLABS) {
      const model = items.find((it) => it.id === like);
      if (model) items.push({ ...model, id, p });
    }
    // Nad Seifertovou nesou vlaky místo pásů jedna společná deska (seifertovaViaduct.ts).
    const seifertova = world.bridgeRails.some(r => r.id === SEIFERTOVA_ANCHOR);
    for (const r of world.bridgeRails) if (r.bridge && (r.t === 'tram' || r.t === 'rail') && !(seifertova && seifertovaRails.has(r.id))) items.push({ id: r.id, p: curveBridgeRail(r).p, w: negrelliRails.has(r.id) ? 2 * negrelliHalfWidth(r.id) : rokytkaRails.has(r.id) ? 2 * ROKYTKA_HALF_WIDTH : noveSpojeniRails.has(r.id) ? 2 * NOVE_SPOJENI_HALF_WIDTH : 3.5, rail: true, tram: r.t === 'tram' });
    const noveSpojeni = world.bridgeRails.some(r => r.id === NOVE_SPOJENI_ANCHOR);
    if (noveSpojeni) for (const { id, p } of noveSpojeniTracks) items.push({ id, p, w: 2 * NOVE_SPOJENI_HALF_WIDTH, rail: true, tram: false });
    // Koleje na náspu u estakády nejsou v OSM mosty, přesto musí jet ve stejné výšce.
    if (world.bridgeRails.some(r => r.id === 13139725)) for (const { id, p } of rokytkaTracks) items.push({ id, p, w: 2 * ROKYTKA_HALF_WIDTH, rail: true, tram: false });
    const mitred = new Set<number | undefined>(items.filter((it) => it.road !== undefined && !it.rail && !it.steps
      && !OWN_JOINTS.test(it.name ?? '') && !OWN_JOINT_IDS.has(it.id) && !RIBBON_LINKS.has(it.id)).map((it) => it.id));
    const profiledUnderdecks = ['Jiráskův most', 'Štefánikův most'].flatMap((name) => {
      const profile = bridgeUnderdeckProfile(name);
      const axis = profile && profileAxis(items, name, terrain, profile.deckWidth ?? 14);
      return profile && axis ? [{ name, profile, axis }] : [];
    });
    const profiledOwnerAt = (x: number, z: number) => profileSupportOwner(x, z, terrain, profiledUnderdecks);
    // konce mostů: volný konec (žádný jiný úsek mostu na něj nenavazuje) dostane nájezd z ulice
    const endKey = (x: number, z: number) => `${Math.round(x * 2)},${Math.round(z * 2)}`;
    const endCount = new Map<string, number>();
    for (const it of items) {
      const p = it.p, n = p.length / 2;
      for (const i of [0, n - 1]) { const k = endKey(p[i * 2], p[i * 2 + 1]); endCount.set(k, (endCount.get(k) ?? 0) + 1); }
    }
    // Obálky cest s rezervou na dosah 0,6 m: daleké mosty vyřadí bez výpočtu vzdálenosti k úsečkám.
    // Úseky všech desek v mřížce; staví se až při prvním dotazu.
    const TOUCH_CELL = 16, TOUCH_REACH = 0.7;
    let touchGrid: Map<string, number[]> | null = null;
    const touchCells = () => {
      const grid = new Map<string, number[]>();
      for (const [k, { p }] of items.entries()) for (let i = 0; i + 3 < p.length; i += 2) {
        const x1 = Math.floor((Math.max(p[i], p[i + 2]) + TOUCH_REACH) / TOUCH_CELL), z1 = Math.floor((Math.max(p[i + 1], p[i + 3]) + TOUCH_REACH) / TOUCH_CELL);
        for (let cx = Math.floor((Math.min(p[i], p[i + 2]) - TOUCH_REACH) / TOUCH_CELL); cx <= x1; cx++)
          for (let cz = Math.floor((Math.min(p[i + 1], p[i + 3]) - TOUCH_REACH) / TOUCH_CELL); cz <= z1; cz++) {
            const key = `${cx},${cz}`;
            const list = grid.get(key);
            if (list) list.push(k, i); else grid.set(key, [k, i]);
          }
      }
      return grid;
    };
    const touchesOtherDeck = (it: typeof items[number], x: number, z: number) => {
      const list = (touchGrid ??= touchCells()).get(`${Math.floor(x / TOUCH_CELL)},${Math.floor(z / TOUCH_CELL)}`);
      if (!list) return false;
      for (let n = 0; n < list.length; n += 2) {
        const other = items[list[n]], i = list[n + 1];
        if (other === it || (it.layer !== undefined && other.layer !== undefined && it.layer !== other.layer)) continue;
        const ax = other.p[i], az = other.p[i + 1], dx = other.p[i + 2] - ax, dz = other.p[i + 3] - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        if (Math.hypot(x - ax - t * dx, z - az - t * dz) <= 0.6) return true;
      }
      return false;
    };

    const deckGeo: THREE.BufferGeometry[] = [];
    const hlavkuvSlabs: number[] = [];
    const hlavkuvShoulders: number[] = [];
    const deckTreads: THREE.BufferGeometry[] = [];
    const deckFar: THREE.BufferGeometry[] = [];
    const pierFar: THREE.BufferGeometry[] = [];
    const pavingTreads: THREE.BufferGeometry[] = [];
    const stoneGeo: THREE.BufferGeometry[] = [];
    const railGeo: THREE.BufferGeometry[] = [];
    const solidParapets = this.solidParapetSpans;
    const kampaRailFar: THREE.BufferGeometry[] = [];
    const jiraskuvRail: THREE.BufferGeometry[] = [], jiraskuvRailFar: THREE.BufferGeometry[] = [];
    /** zábradlí u okruhu na Malovance, spojí se do průběžných linií až po položení všech desek */
    const fence: RailPiece[] = [];
    this.stefanik = prepareStefanik(world, terrain);
    if (this.stefanik) {
      deckGeo.push(this.stefanik.deck, this.stefanik.stairs.mesh);
      for (const guard of this.stefanik.guards) {
        // U prudkých ramen zachovat svislá čela, aby se u obrátky nerozevřela mezera.
        railGeo.push(Math.abs(guard.ha - guard.hb) > 1
          ? gradedSlab({ ...guard, hw: 0.075, ha: guard.ha + 1.1, hb: guard.hb + 1.1 }, 1.1)
          : sideWall(guard, 0, 1.1, 0.15, 0, 0.04));
        solidParapets.push({ span: guard, offset: 0, height: 1.1, halfWidth: 0.075 });
      }
    }
    const pierGeo: THREE.BufferGeometry[] = [];
    for (const seg of troja.spans) this.addSeg({ ...seg, clipStartCap: true, clipEndCap: true });
    this.walls.push(...troja.walls);
    this.navigationWalls.push(...troja.navigation);
    const funicular = FOOTBRIDGES.flatMap((spec) => funicularFootbridge(spec, world.bridges, (x, z) => terrain.heightAt(x, z)) ?? []);
    for (const f of funicular) {
      this.addSeg({ ...f.bounds, floorAt: f.floorAt });
      this.walls.push(...f.walls);
      for (const seg of f.guards) this.parapet(seg, 0, f.rail);
      deckGeo.push(f.deck);
      railGeo.push(...f.detail);
    }
    const archGeo: THREE.BufferGeometry[] = [];
    const pavingGeo: THREE.BufferGeometry[] = [];
    /** dlažba Karlova mostu zvlášť: jen tu v Ultra střídá podrobné těleso, Čertovka a rampy na Kampě zůstávají */
    const charlesPaving: THREE.BufferGeometry[] = [];
    const kampaRails: THREE.BufferGeometry[] = [];
    const copingGeo: THREE.BufferGeometry[] = [];
    const asphaltGeo: THREE.BufferGeometry[] = [];
    const trackGeo: THREE.BufferGeometry[] = [];
    const cech = this.cech = prepareCech(world, terrain.data);
    if (cech) {
      const mesh = (vertices: number[]) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
        g.computeVertexNormals();
        return g;
      };
      const ramps = mesh(cech.deck);
      deckGeo.push(ramps);
      asphaltGeo.push(mesh(cutCechAsphalt(cech.asphalt)));
      // Deska přes řeku používá běžné segmenty, na předmostích rozhodují
      // přesné trojúhelníky. Obálka slouží jen pro zařazení do mřížky.
      ramps.computeBoundingBox();
      const { min, max } = ramps.boundingBox!;
      this.addSeg({ ax: min.x, az: min.z, bx: max.x, bz: max.z, hw: 0, ha: 0, hb: 0, floorAt: cech.deckAt });
      for (const guard of cech.guards) {
        railGeo.push(sideWall(guard, 0, 1, 0.1));
        const { ax, az, bx, bz, ha, hb } = guard;
        this.walls.push({ ax, az, bx, bz, base: Math.min(ha, hb), top: Math.max(ha, hb) + 1 });
      }
    }
    const jiraskuv = prepareJiraskuv(world, terrain);
    this.jiraskuvStairs = jiraskuv ? jiraskuvStairs(jiraskuv.deckAt) : null;
    const stairJoin = this.jiraskuvStairs?.outerJoin;
    const parapetJoin = stairJoin && jiraskuv ? joinJiraskuvParapet(stairJoin, jiraskuv.guards) : null;
    if (this.jiraskuvStairs) {
      deckTreads.push(this.jiraskuvStairs.mesh);
      deckFar.push(this.jiraskuvStairs.far);
      for (const guard of this.jiraskuvStairs.guards) {
        const { ax, az, bx, bz, ha, hb, side } = guard;
        this.deckGuards.push({ ax, az, bx, bz, base: ha - .4, endBase: hb - .4, top: ha + 1, topB: hb + 1, deckGuard: true, slopedGuard: true, id: -1 });
        // Vnitřní stranu kryje zeď až k výřezu.
        if (side < 0 || bz > JIRASKUV_STAIR_OPENING_START) {
          const start = side < 0 ? 0 : Math.max(0, (JIRASKUV_STAIR_OPENING_START - az) / (bz - az));
          const visible = subSeg(guard, start, 1);
          railGeo.push(gradedSlab({ ...visible, hw: .03, ha: visible.ha + 1, hb: visible.hb + 1 }, .06));
          const posts = Math.max(1, Math.ceil(Math.hypot(visible.bx - visible.ax, visible.bz - visible.az) / .6));
          for (let j = 0; j <= posts; j++) {
            const p = subSeg(visible, j / posts, j / posts);
            const post = box(.055, 1, .055);
            // Obě čela zakrývá schodiště a madlo.
            post.setIndex(Array.from(post.index!.array).filter((_, i) => i < 12 || i >= 24));
            railGeo.push(post.translate(p.ax, p.ha + .5, p.az));
          }
          jiraskuvRailFar.push(sideWall(visible, 0, 0.06, 0.06, 0.94));
        }
      }
    }
    if (jiraskuv) {
      this.jiraskuvRoadDeck = { ids: jiraskuv.ids, deckAt: jiraskuv.deckAt };
      deckGeo.push(jiraskuv.deck);
      asphaltGeo.push(jiraskuv.asphalt);
      for (const span of jiraskuv.spans) this.addSeg(span);
      for (const original of jiraskuv.guards) {
        const join = parapetJoin?.original === original ? parapetJoin : null;
        const parts = this.jiraskuvStairs && !join ? stairOpening(original.ax, original.az, original.bx, original.bz) : [0, 1];
        for (let i = 0; i < parts.length; i += 2) {
          if (parts[i + 1] - parts[i] < 1e-6) continue;
          const guard = join?.bridge ?? subSeg(original, parts[i], parts[i + 1]);
          addJiraskuvParapet(jiraskuvRail, guard, join?.bridgeCut);
          jiraskuvRailFar.push(jiraskuvFarParapet(guard, join?.bridgeCut));
          const { ax, az, bx, bz, ha, hb } = guard;
          this.walls.push({ ax, az, bx, bz, base: Math.min(ha, hb), top: Math.max(ha, hb) + 1.1 });
        }
      }
    }
    const station = new Map<number, DeckSeg[]>();
    /** železniční desky, které dostanou zábradlí po položení všech úseků */
    const guardedRail: DeckSeg[] = [];
    const edges: { seg: DeckSeg; stone: boolean }[] = [];
    const tramEdges = new Map<number, number[][]>();
    const lanes: { seg: DeckSeg; trojaEnd?: boolean; tram: boolean; surface?: THREE.BufferGeometry; end?: RoadEndProfile; profile?: (x: number, z: number) => number; overlap?: number }[] = [];
    const charlesParts: { p: ArrayLike<number>; heights: number[] }[] = [];
    let stairGap: { x: number; z: number; ox: number; oz: number } | null = null;
    const ringGeo: THREE.BufferGeometry[] = [];
    const soffitGeo: THREE.BufferGeometry[] = [];
    const charles = this.charlesPlan(items.filter((it) => it.name === 'Karlův most').map((it) => it.p), terrain);
    if (charles) this.kampaStairs.push(...charles.stairs);
    const balusterGeo: THREE.BufferGeometry[] = [];
    const historicPieces: BridgePiece[] = [], manesPieces: (BridgePiece & { close?: boolean })[] = [];
    const manes = items.some(it => it.name === MANES) ? { ...manesDeck(terrain), surveyArm: undefined, historic: undefined, ipr: null } : null;
    const palackeho = items.some(it => it.name === PALACKEHO) ? { ...palackehoDeck(terrain), surveyArm: undefined, historic: undefined, ipr: null } : null;
    const shared = [...riverDecks(terrain, hlavkuv, cech).filter(d => items.some(it => it.name === d.name)), ...(manes ? [manes] : []), ...(palackeho ? [palackeho] : [])];
    for (const [j, d] of shared.entries()) {
      const clip = d.surveyArm !== undefined || (d.name === CECH && !!cech);
      const seg = (a: number, b: number): DeckSeg => ({
        ax: d.ax + d.ux * a, az: d.az + d.uz * a, bx: d.ax + d.ux * b, bz: d.az + d.uz * b,
        ha: d.height(a), hb: d.height(b), hw: d.hw, way: -1 - j,
        // Mánesův most: zaoblený přesah před západním koncem ležel pod zemí nábřeží a auto z něj nevyjelo (#1620).
        clipStartCap: clip || ((d.name === LEGII || d.name === MANES) && a === d.breaks[0]),
        clipEndCap: clip || (d.name === LEGII && b === d.breaks.at(-1)),
      });
      const profile = (x: number, z: number) => d.height(d.station(x, z));
      for (let i = 1; i < d.breaks.length; i++) {
        const s = seg(d.breaks[i - 1], d.breaks[i]);
        this.addSeg(s);
        if (d.name === MANES || d.name === PALACKEHO) continue; // Přesná deska je součástí modelu.
        // Spodní plocha zůstává uzavřená; klenba leží o několik centimetrů níže a je viditelná před ní.
        if (d.name === HLAVKUV) hlavkuvSlabs.push(deckGeo.length);
        deckGeo.push(d.historic ? gradedSlab(s, d.name === CECH ? 0.6 : 1.4) :
          segmentBox(s, d.surveyArm === 0 ? 0.7 : 1.4, 0));
        if (d.name !== CECH) {
          edges.push({ seg: s, stone: true });
          if (d.name === LEGII) {
            lanes.push({ seg: { ...s, hw: 3.7 }, tram: false, profile }); // šířka ulice z OSM
            // Koleje na obou krátkých přesazích desky za konce mostních cest OSM.
            const west = d.breaks[i - 1] < 0;
            if (west || d.breaks[i] > d.length) for (const it of items) {
              if (!it.tram) continue;
              const p = it.p, o = [0, p.length - 2].find(k =>
                Math.abs(d.station(p[k], p[k + 1]) - (west ? 0 : d.length)) < 0.25 && Math.abs(d.offset(p[k], p[k + 1])) < d.hw);
              if (o === undefined) continue;
              const off = d.offset(p[o], p[o + 1]), approach = seg(west ? d.breaks[0] : d.breaks[i], d.station(p[o], p[o + 1]));
              lanes.push({ seg: { ...approach, ax: approach.ax + off * d.uz, az: approach.az - off * d.ux, bx: p[o], bz: p[o + 1], hw: 1.75 }, tram: true, profile });
            }
          }
        } else {
          lanes.push({ seg: { ...s, hw: 5.55 }, tram: false });
          for (const side of [-1, 1]) for (const y of [0.09, 1.03])
            railGeo.push(sideWall(s, side * (d.hw - 0.25), 0.11, 0.14, y));
          for (const side of [-1, 1]) {
            const off = side * (d.hw - 0.25);
            this.walls.push({ ax: s.ax + d.uz * off, az: s.az - d.ux * off, bx: s.bx + d.uz * off, bz: s.bz - d.ux * off,
              base: Math.min(s.ha, s.hb) - 0.12, top: Math.max(s.ha, s.hb) + 1.14 });
          }
          // Secesní výplně patří na most, ne na prodloužený nájezd nad silnicí.
          const span = d.breaks[i] - d.breaks[i - 1];
          const decorated = Math.min(d.breaks[i], d.length) - d.breaks[i - 1];
          const count = Math.ceil(decorated / 2.45);
          for (let k = 0; k < count; k++) {
            const w = decorated / count, mid = (k + 0.5) * w / span;
            const p = subSeg(s, mid, mid);
            for (const side of [-1, 1]) {
              const off = side * (d.hw - 0.25), x = p.ax + d.uz * off, z = p.az - d.ux * off;
              const geo = artNouveauPanel(w).rotateZ(Math.atan2(s.hb - s.ha, d.breaks[i] - d.breaks[i - 1]))
                .rotateY(Math.atan2(-d.uz, d.ux)).translate(x, p.ha, z);
              historicPieces.push({ geo, color: '#547465', far: false });
              railGeo.push(box(0.10, 1, 0.10).translate(x, p.ha + 0.53, z));
            }
          }
        }
      }
      if ('water' in d) {
        const { pieces, walls, navigation, lamps } = buildManesBridge(d, terrain, strip);
        manesPieces.push(...pieces);
        this.walls.push(...walls);
        this.navigationWalls.push(...navigation);
        this.manesLamps.push(...lamps);
      } else if ('level' in d) {
        const { pieces, walls, navigation, lamps, supports, floors, spans } = buildPalackehoBridge(d, terrain, strip);
        for (const { geo, keep } of pieces) if (!keep) bodyPart(geo, 'palackeho');
        this.palackehoBody = { origin: [d.ax, d.az], breaks: d.breaks, heights: d.breaks.map(d.height), spans, piers: supports, water: d.level };
        for (const floor of floors) this.addSeg(floor);
        const { far: [end, , half] } = PALACKEHO_APRON, apron = seg(end, 0);
        this.addSeg({ ...apron, hw: half, floorAt: (x, z) => onPalackehoApron(d.station(x, z), d.offset(x, z)) ? d.height(0) : null });
        manesPieces.push(...pieces);
        this.walls.push(...walls);
        this.navigationWalls.push(...navigation);
        this.palackehoLamps.push(...lamps);
        for (const { s, bottom, top } of supports)
          this.supportAudit.push({ bridge: d.name, source: 'profile', ...d.at(s), bottom, top, halfWidth: PALACKEHO_FACE });
      } else if (d.historic) {
        if (d.name === LEGII) {
          const { flights, platform } = legiiStairs(
            (s, u) => [d.ax + s * d.ux + u * d.uz, d.az + s * d.uz - u * d.ux],
            d.height, terrain.waterLevelAsl, (x, z) => terrain.heightAt(x, z));
          for (const run of [...flights, platform]) {
            this.addSeg({ ...run, clipStartCap: true, clipEndCap: true });
            // Plynulá kolize, jen kresba má stupně přibližně po 17 cm.
            const n = Math.max(1, Math.round((run.hb - run.ha) / 0.17));
            const base = terrain.heightAt(run.ax, run.az) - 0.5;
            for (let k = 0; k < n; k++) {
              const step = subSeg(run, k / n, (k + 1) / n);
              stoneGeo.push(gradedSlab({ ...step, ha: step.hb }, step.hb - base));
            }
            const f = deckFrame(run.ax, run.az, run.bx, run.bz);
            for (const side of [-1, 1]) {
              if (run === platform && side > 0) continue; // k hornímu rameni
              const off = side * run.hw;
              stoneGeo.push(sideWall(run, off, 1, 0.2, 0, 0));
              this.walls.push({ ax: run.ax + f.uz * off, az: run.az - f.ux * off,
                bx: run.bx + f.uz * off, bz: run.bz - f.ux * off, base, top: run.hb + 1 });
            }
          }
        }
        const body = historicVaults(d, d.historic, terrain, historicPieces, this.walls, this.navigationWalls);
        if ('cech' in body) this.cechBody = body.cech; else this.legiiBody = body.legii;
        for (const p of d.historic.towers) {
          const y = Math.max(terrain.heightAt(p.x, p.z) + 0.05, d.height(p.station));
          const base = Math.min(terrain.heightAt(p.x, p.z) - 0.4, y - 1.5);
          const size = bridgeTower(d.name, p, y, base, historicPieces);
          const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) =>
            [p.x + size.half * (a * d.ux + b * d.uz), p.z + size.half * (a * d.uz - b * d.ux)]);
          for (let i = 0; i < 4; i++) {
            const [ax, az] = corners[i], [bx, bz] = corners[(i + 1) % 4];
            this.walls.push({ ax, az, bx, bz, base, top: size.top });
          }
        }
        const crowns = historicPieces.length;
        for (const h of d.historic.heads) {
          pierCrown(h.guardian, d.height(h.station) - 0.75, false, historicPieces);
          pierCrown(h.hydra, d.height(h.station) - 0.75, true, historicPieces);
        }
        if (d.name === CECH) for (const { geo } of historicPieces.slice(crowns)) bodyPart(geo, 'cech');
        for (const p of d.historic.lamps) {
          // Na Legiích sokl vystupuje nad parapet a sahá až k desce i v místě, kde parapet ustupuje rozšíření.
          const cech = d.name === CECH, h = cech ? 0.18 : 1.26;
          const baseY = d.height(p.station), y = baseY + (cech ? 0.15 : 1.24);
          const geo = new THREE.BoxGeometry(0.54, h, 0.54)
            .rotateY(p.yaw).translate(p.x, y - h / 2, p.z);
          historicPieces.push({ geo, color: '#8a8074', far: false });
          const design = (cech ? 'cech' : 'legii') as Exclude<BridgeLampDesign, 'manes'>;
          const head = cech ? 5.05 : 8.65;
          this.historicLamps.push({ design, x: p.x, z: p.z, yaw: p.yaw, y, head, ...(cech ? {} : { layerBaseY: baseY }) });
          // Collide with the sidewalk plinth only; leave space to walk around the post.
          this.walls.push(...bridgeLampCollision({ x: p.x, z: p.z, y: cech ? y : y - 1.24, yaw: p.yaw }, 0.28, 1.4));
        }
      } else if (d.ipr) addSurveyedVaults(d, d.ipr, deckGeo, soffitGeo, this.walls);
      else addRoadVaults(d, terrain, deckGeo, soffitGeo, this.walls);
      addBankAbutments(d, terrain, deckGeo, this.walls);
    }
    const wilsonova = prepareWilsonova(world, terrain, p => {
      const hs = Array.from({ length: p.length / 2 }, (_, i) => terrain.heightAt(p[2 * i], p[2 * i + 1]));
      return deckHeights(cumLength(p), hs, hs.map(() => true), -Infinity, [null, null]).map(h => h + 0.15);
    });
    if (wilsonova) {
      for (const part of wilsonova.panels) {
        this.addSeg(part.bounds);
        deckGeo.push(part.geometry(false));
        asphaltGeo.push(part.geometry(true));
      }
      this.walls.push(...wilsonova.walls);
      for (const guard of wilsonova.guards) addHighwayGuard(railGeo, guard, 0);
    }
    // Obnovované cesty zpracujeme po původních, aby se stávající profily
    // ani jejich nájezdy nepřepočítávaly.
    this.roadWidths = Float32Array.from(items, item => item.road ?? 0);
    const patockovaFloor = patockovaFloors();
    this.plynojemWalk = items.findIndex(it => it.id === 128553086);
    const highDecks = new Map<number, HighDeck>();
    const fills: [number, Pick<HighDeck, 'hw' | 'approaches' | 'stairs' | 'p' | 'rails'>][] = [];
    const routes = items.map((it, way) => ({ it, way, restoring: false }))
      // sjezdy, které se dorovnávají na sousední desku, až po ní
      .sort((a, b) => Number(DECK_JOINS.has(a.it.id)) - Number(DECK_JOINS.has(b.it.id)));
    const river = world.water.find(w => w.id === 19221) ?? null; // Vltava včetně břehů ostrovů
    const dockSite: GangwaySite = {
      bank: (x, z) => {
        const river = terrain.water, pool = river?.pool(x, z) || river?.poolNear(x, z, 2);
        return pool && river ? terrain.heightAt(x, z) >= river.levelAt(x, z, pool) + 0.25 : !terrain.isWater(x, z);
      },
      ground: (x, z) => terrain.heightAt(x, z),
      level: (x, z) => {
        const river = terrain.water, pool = river?.pool(x, z) || river?.poolNear(x, z, 8);
        return pool && river ? river.levelAt(x, z, pool) : undefined;
      },
      quay: (ax, az, bx, bz) => river && quayCrossing(river, terrain, ax, az, bx, bz),
      fairway: (x, z) => sightseeingRoute.project(x, z).d <= 5,
    };
    const docks = planGangways(items, endKey, endCount, touchesOtherDeck, dockSite);
    const vyton = items.some(it => it.id === 158905793);
    const ground = (x: number, z: number) => terrain.heightAt(x, z);
    if (vyton) {
      const body = vytonDeck(ground);
      deckGeo.push(...body.deck);
      railGeo.push(...vytonWires(body.spans));
      pierGeo.push(...body.masonry);
      this.walls.push(...body.walls);
      for (const span of body.spans) this.addSeg(span);
      // Společné podpěry místo čtyř řad pod souběžnými pásy.
      for (const x of [-593.3, -523.1]) {
        const { z, y } = vytonSection(x);
        const bottom = ground(x,z)-0.25, top = y-1.26;
        const yaw = Math.atan(0.257);
        pierGeo.push(box(3,top-bottom,11).rotateY(yaw).translate(x,(bottom+top)/2,z));
        const corners = [[-1.5,-5.5],[1.5,-5.5],[1.5,5.5],[-1.5,5.5]].map(([u,v]) =>
          [x+u*Math.cos(yaw)+v*Math.sin(yaw),z-u*Math.sin(yaw)+v*Math.cos(yaw)]);
        for (const [j,[ax,az]] of corners.entries()) {
          const [bx,bz] = corners[(j+1)%4];
          const wall = { ax, az, bx, bz, base: bottom, top };
          this.walls.push(wall);
          this.navigationWalls.push(wall);
        }
        this.supportAudit.push({bridge:'Železniční most pod Vyšehradem',source:'generic',x,z,bottom,top,halfWidth:5.5});
      }
    }
    const slupi = naSlupiDeck(items, ground);
    if (slupi) {
      deckGeo.push(slupi.geo);
      this.addSeg(slupi.deck);
      this.walls.push(...slupi.walls);
    }
    let vltavskaJoinEnd: { seg: DeckSeg; depth: number } | null = null;
    let vltavskaJoinStart: DeckSeg | null = null;
    for (const { it, way, restoring } of routes) {
      if (it.rail && slupi?.tracks.has(it.id)) continue;
      if (vyton && vytonRails.has(it.id)) continue;
      if (vyton && vytonWalks.has(it.id)) {
        for (const [index, piece] of vytonWalk(it.id, ground).entries()) {
          if (index === 1 && !it.steps) this.vytonLamps.push(...vytonLights(it.id, piece, railGeo));
          const seg = { ...piece, way };
          if (it.steps) {
            addStairSurface(deckGeo, deckTreads, seg, 0.28);
            // Podesta mezi rameny spočívá na dvou stojkách uvnitř půdorysu schodů.
            if (index === 1) for (const [x, z] of [[seg.ax, seg.az], [seg.bx, seg.bz]]) {
              const base = ground(x, z) - 0.15, top = seg.ha - 0.25;
              railGeo.push(box(0.16, top - base, 0.16).translate(x, (base + top) / 2, z));
              this.walls.push({ ax: x - 0.08, az: z, bx: x + 0.08, bz: z, base, top });
            }
            this.addSeg({ ...seg, depth: 0.29, stairAt: stairFloor(seg) });
          } else {
            deckGeo.push(gradedSlab(seg, 0.32));
            this.addSeg({ ...seg, depth: 0.32 });
          }
          edges.push({seg,stone:false});
        }
        continue;
      }
      if (docks.skip.has(way)) continue;
      const dock = docks.plans.get(way);
      if (dock) {
        this.addGangway(dock, way, it.w / 2, terrain, deckGeo, railGeo, it.id === 141493836);
        if (it.id === 485075832) {
          const wl = terrain.waterLevelAt(dock.p[dock.p.length - 2], dock.p[dock.p.length - 1]);
          const stairs = buildJanackovoStairs(wl, way);
          this.quayGates.push(stairs.gate);
          deckGeo.push(...stairs.decks);
          deckTreads.push(...stairs.deckTreads);
          deckFar.push(...stairs.farDecks);
          pierGeo.push(...stairs.piers);
          stoneGeo.push(...stairs.stoneDetails);
          pierFar.push(...stairs.farPiers);
          for (const seg of stairs.segs) this.addSeg(seg);
          for (const r of stairs.rails) addOpenBridgeRail(railGeo, r, 0, 1.8, true);
          this.walls.push(...stairs.walls);
        }
        continue;
      }
      if (wilsonova?.roads.has(it.id) && !it.rail) {
        const north = wilsonova.north.get(it.id);
        for (const part of north?.parts ?? []) {
          const seg = { ...part, way };
          this.addSeg(seg);
          deckGeo.push(segmentBox(seg, 1.4, 0));
          lanes.push({ seg: { ...seg, hw: it.road! / 2 }, tram: false });
          edges.push({ seg, stone: false });
        }
        const heights = wilsonova.named.get(it.id);
        if (it.name && heights) this.named.push({ name: it.name, pts: it.p, heights, hw: it.w / 2 });
        continue;
      }
      if (it.id === KAMPA_PARK && !it.rail) {
        const matches = world.bridges.filter(r => r.id === it.id);
        const park = matches.length === 1 && endCount.get(endKey(it.p[0], it.p[1])) === 1 &&
          endCount.get(endKey(it.p[2], it.p[3])) === 1 && kampaParkRamp(matches[0], terrain, RAMP_SLOPE);
        if (park) {
          this.addSeg({ ...park.bounds, way, floorAt: park.floorAt });
          deckGeo.push(park.deck);
          for (const guard of park.guards) stoneGeo.push(gradedSlab(guard, 1.35));
          this.walls.push(...park.walls);
          continue;
        }
      }
      if (it.id === CERTOVKA_BRIDGE) {
        this.addCertovka(terrain, pavingGeo, deckGeo, pierGeo, stoneGeo, railGeo);
        continue;
      }
      let p: number[] = malovankaDeckAxis(it.id, it.p) ?? okruhAxis(it.id, it.p) ?? profiledAxis(it.id, it.p) ?? Array.from(it.p);
      const barrandov = barrandovApproach(it.id, p);
      // Čelo posunout 3,2 m po ose 121679888. Jinak buňka náspu zvedne
      // i pěší lávku 116767540 pod silnicí o téměř šest metrů.
      if (it.id === 913591235) { p[0] = 3203.59; p[1] = 5096.53; }
      // Severní konec Trojského mostu má tři metry před koncem osy téměř
      // přímý mezibod (odchylka 5 cm). Půlkruh předchozího dílu jinak
      // přesáhne krátký poslední díl a zvedne sjezd zpět o 36 cm.
      if (it.id === 173751818 && p.length === 6) {
        const dx = p[4] - p[0], dz = p[5] - p[1], sx = p[2] - p[4], sz = p[3] - p[5];
        if (Math.hypot(sx, sz) < 4 && Math.abs(dx * sz - dz * sx) < 0.1 * Math.hypot(dx, dz)) p.splice(2, 2);
      }
      // Na ostrově přechází široká rampa do cesty 1020334255. Poslední
      // kolmice chodců musí i při bočním odsazení ležet celá na nástupu.
      if (it.id === stvanicka.island) p.unshift(1691.2, -938.4);
      const negrelli = it.rail && negrelliRails.has(it.id);
      if (negrelli) p = Array.from(negrelliAxis(it.id, p));
      const rokytka = it.rail && rokytkaRails.has(it.id);
      if (rokytka) p = Array.from(rokytkaAxis(it.id, p));
      const nove = it.rail && noveSpojeni && noveSpojeniRails.has(it.id);
      if (nove) p = seifertovaAxis(p);
      // Skutečná výška desky z DMP: osa se prodlouží o nájezdy na opěrách.
      const high = highDeck(it.id, p, it.w / 2, terrain);
      if (high) { p = high.p; highDecks.set(it.id, high); (high.noPoles ? this.poleFree : this.raised).push(high); }
      p = crestAxis(it.id, p);
      let n = p.length / 2;
      if (n < 2) continue;
      // Nástup u uzlu 3073440772 je kolmý na chodník. První stupeň
      // začíná až za jeho osou, jinak má boční přesah nad svahem.
      if (it.id === 303049011) {
        const d = Math.hypot(p[2] - p[0], p[3] - p[1]);
        p[0] += 0.25 * (p[2] - p[0]) / d;
        p[1] += 0.25 * (p[3] - p[1]) / d;
        // Poslední uzel je v ose lávky. Stupně končí na její bližší hraně.
        if (n === 4) p[7] += 1.3;
      }
      const portServiceRoad = it.id === 916606235;
      const hlavkuvWestWalk = it.id === 34186384;
      // Jižní konec Trojského mostu: OSM 173751818 sdílí uzel s cyklostezkou, proto ho endCount
      // nebere jako volný konec a deska zůstane 4,5 m nad ulicí Pod Lisem (#1757).
      const trojaSouthJoin = it.id === 173751818 || it.id === 262281980 || it.id === 305974710 || it.id === 305974720;
      const kampaNorthRoute = it.id === KAMPA_NORTH || (n === 2 && isKampaNorth({
        ax: p[0], az: p[1], bx: p[2], bz: p[3], ha: 0, hb: 0, hw: it.w / 2,
      } as EdgeSeg));
      // Vrchol je břeh jen tehdy, když DMR neleží pod hladinou nejbližší zdrže. Na okraji
      // vodního rastru bývá buňka označená jako souš, přesto je bod několik metrů pod vodou.
      let hs: number[] = [], land: boolean[] = [];
      const physicalBank = (x: number, z: number) => {
        const river = terrain.water;
        const exact = river?.pool(x, z);
        const pool = exact || river?.poolNear(x, z, 2);
        return pool && river ? terrain.heightAt(x, z) >= river.levelAt(x, z, pool) + 0.25 : !terrain.isWater(x, z);
      };
      const bank = (x: number, z: number) => {
        if (kampaNorthRoute || portServiceRoad) return !terrain.isWater(x, z);
        const river = terrain.water;
        const exact = river?.pool(x, z);
        const near = exact ? 0 : river?.poolNear(x, z, 2) ?? 0;
        return exact || (near && river?.pools[near - 1]?.id === 'troja') ? physicalBank(x, z) : !terrain.isWater(x, z);
      };
      const waterLevelNear = (x: number, z: number, radius = 2) => {
        const river = terrain.water;
        const exact = river?.pool(x, z);
        // Obslužná cesta vede rovnoběžně s hranou vodní masky, její osa vodu nekříží.
        const nearby = exact || portServiceRoad ? 0 : river?.poolNear(x, z, radius) ?? 0;
        const pool = exact || (restoring || (nearby && river?.pools[nearby - 1]?.id === 'troja') ? nearby : 0);
        return pool && river ? river.levelAt(x, z, pool) : undefined;
      };
      const cruiseCorridor = (x: number, z: number) =>
        sightseeingRoute.project(x, z).d <= 5 + it.w / 2;
      const joinsBank = restoring && (it.id === 102252345 || it.id === 38254384);
      const imperialIsland = it.id === 38104801;
      const lowDeck = restoring && it.road === undefined && !it.rail;
      // Fotografie původního mostu polní dráhy uvádí 5,10 m pod deskou.
      const islandSlab = 0.4;
      const islandClearance = 5.1 + islandSlab - 0.15;
      const oldTownDock = it.id === 904269245;
      const dockAccess = it.id === 475918302 || oldTownDock;
      const shortCyclewayApproach = restoring && it.id === 48056114;
      const clearanceNear = (x: number, z: number, radius = 2) => {
        const river = terrain.water;
        const pool = river?.pool(x, z) || river?.poolNear(x, z, radius);
        return imperialIsland ? islandClearance : lowDeck ? 0.8 : bridgeClearance(pool && river ? river.pools[pool - 1]?.id : undefined);
      };
      const sample = () => {
        hs = []; land = [];
        for (let i = 0; i < n; i++) {
          land.push(bank(p[i * 2], p[i * 2 + 1]));
          const x = p[2 * i], z = p[2 * i + 1];
          // Zářez Spojovací patří jen silnici. Koleje i výhybky drží výšku náspu.
          hs.push(it.rail && inSpojovaci(x, z) ? libenRailHeight(x, z, fieldHeight(terrain.data, x, z)) : terrain.bankAt(x, z));
        }
      };
      sample();
      const routeLevel = () => {
        let level = -Infinity;
        let clearance = imperialIsland ? islandClearance : lowDeck ? 0.8 : 6.5;
        for (let i = 0; i < n - 1; i++) {
          const mx = (p[i * 2] + p[i * 2 + 2]) / 2, mz = (p[i * 2 + 1] + p[i * 2 + 3]) / 2;
          const local = kampaNorthRoute
            ? terrain.isWater(mx, mz) ? terrain.waterLevelAt(mx, mz) : undefined
            : waterLevelNear(mx, mz);
          if (local !== undefined) {
            level = Math.max(level, local);
            clearance = Math.max(clearance, clearanceNear(mx, mz));
          }
        }
        waterClearance = clearance;
        return level;
      };
      let waterClearance = 6.5;
      let wl = routeLevel(), overWater = wl > -Infinity;
      const approachEnds: [boolean, boolean] = [false, false];
      const endpoints = [
        { side: 0 as const, x: p[0], z: p[1], ix: p[2], iz: p[3] },
        { side: 1 as const, x: p[(n - 1) * 2], z: p[(n - 1) * 2 + 1], ix: p[(n - 2) * 2], iz: p[(n - 2) * 2 + 1] },
      ];
      if ((overWater || portServiceRoad) && !kampaNorthRoute) for (const { side, x, z, ix, iz } of endpoints) {
        const length = Math.hypot(ix - x, iz - z) || 1;
        const bankX = x + (x - ix) * 6 / length, bankZ = z + (z - iz) * 6 / length;
        let extension: number[] | null;
        if (it.id === stvanicka.northBank && side === 0) {
          extension = [1757.5, -1191.2]; // OSM 1020334258
        } else if (it.id === stvanicka.southBank && side === 1) {
          extension = [1787.5, -883.6]; // OSM 1020334257
        } else if (portServiceRoad || (it.id === 250682927 && side === 0)) {
          extension = !terrain.isWater(bankX, bankZ) ? [bankX, bankZ] : null;
        } else if (shortCyclewayApproach && side === 0) {
          // Na severním konci navazuje cyklostezka níž než vodorovný okraj mostovky.
          extension = physicalBank(bankX, bankZ) ? [bankX, bankZ] : null;
        } else if (hlavkuvWestWalk && side === 0) {
          // Západní chodník vybíhá z mostu k navazující pěší cestě OSM 651658580.
          const bend = toLocal(50.0974638, 14.4366780);
          const shore = toLocal(50.0974549, 14.4366364);
          extension = !terrain.isWater(...shore) ? [...bend, ...shore] : null;
        } else if (oldTownDock) {
          // Konec navazujícího chodníku Staroměstské náplavky (OSM 904269246).
          const shore = toLocal(50.0916654, 14.4161953);
          extension = side === 1 && physicalBank(...shore) ? shore : null;
        } else if (dockAccess) {
          // Břeh je jen na jednom konci přístupu. Nájezd nesmí
          // pokračovat za plovoucí konec ani minout chodník.
          extension = !terrain.isWater(bankX, bankZ) ? [bankX, bankZ] : null;
        } else {
          if (!joinsBank && (physicalBank(x, z) || endCount.get(endKey(x, z)) !== 1 || touchesOtherDeck(it, x, z))) continue;
          const level = waterLevelNear(x, z, 8);
          if (level === undefined) continue;
          extension = bankApproach(x, z, ix - x, iz - z, level,
            joinsBank ? (a, b) => !terrain.isWater(a, b) : physicalBank,
            (a, b) => terrain.heightAt(a, b), LONGEST_APPROACH, RAMP_SLOPE, clearanceNear(x, z, 8));
        }
        if (!extension) continue;
        if (side === 0) {
          const reversed: number[] = [];
          for (let i = extension.length - 2; i >= 0; i -= 2) reversed.push(extension[i], extension[i + 1]);
          p = [...reversed, ...p];
        } else p.push(...extension);
        approachEnds[side] = true;
        n = p.length / 2;
        sample();
      }
      wl = routeLevel(); overWater = wl > -Infinity;
      // Když konec nad vodou nemá ani břeh po ose, ani jinou mostovku, nejde o přechod. Nevykreslujeme
      // samostatnou desku ve vzduchu; dosažitelné konce výše dostaly skutečný nájezd.
      const unsupportedEnd = it.name !== 'Karlův most' && ([0, n - 1] as const).some((i, side) => overWater && !land[i] &&
        endCount.get(endKey(p[i * 2], p[i * 2 + 1])) === 1 && !touchesOtherDeck(it, p[i * 2], p[i * 2 + 1]) && !approachEnds[side]);
      if (unsupportedEnd && !restoring) {
        routes.push({ it, way, restoring: true });
        continue;
      }
      let cum = cumLength(p);
      // úroveň ulice za volným koncem na souši: terén v koncovém vrcholu, nebo 6 m za ním, je-li výš (břeh pod
      // předmostím bývá v DMR zahloubený, u Staroměstské mostecké věže 1,2 m proti 4 m na náměstí)
      const street = (e: number, f: number): number | null => {
        const side = e === 0 ? 0 : 1;
        const endBank = kampaNorthRoute ? land[e] : physicalBank(p[e * 2], p[e * 2 + 1]);
        if (!overWater || !endBank || (!trojaSouthJoin && endCount.get(endKey(p[e * 2], p[e * 2 + 1])) !== 1 && !approachEnds[side])) return null;
        const dx = p[e * 2] - p[f * 2], dz = p[e * 2 + 1] - p[f * 2 + 1], l = Math.hypot(dx, dz) || 1;
        const bx = p[e * 2] + (dx / l) * 6, bz = p[e * 2 + 1] + (dz / l) * 6;
        const outerBank = kampaNorthRoute ? !terrain.isWater(bx, bz) : physicalBank(bx, bz);
        return outerBank ? Math.max(hs[e], terrain.heightAt(bx, bz)) : hs[e];
      };
      const ends: [number | null, number | null] = [street(0, 1), street(n - 1, n - 2)];
      const isCharles = it.name === 'Karlův most';
      // vrchol tam, kde nájezd dosáhne plné výšky nad hladinou (jinak by most bez mezilehlých vrcholů zůstal plochý);
      // Karlův most: vrcholy po 8 m (profil se plošinou a nájezdy) a okraje mezery v parapetu nad schodištěm
      const L = cum[n - 1];
      const at: number[] = [];
      // Prvních sedm metrů na západě nese úrovňové křížení s pěšinou.
      if (it.id === 1419167549) at.push(L - 7);
      if (it.id === 1488042434) at.push(7);
      let gap: { s: number; side: 1 | -1 } | null = null;
      if (isCharles && charles) {
        for (let d = 8; d < L; d += 8) at.push(d);
        const line = [{ pts: p, heights: hs, hw: CHARLES_HW }];
        const h = nearestOnDeck(line, charles.gap.x, charles.gap.z), o = nearestOnDeck(line, charles.gap.ox, charles.gap.oz);
        if (h && o && h.dist < 1) { gap = { s: h.s, side: o.side }; at.push(h.s - CHARLES_GAP, h.s + CHARLES_GAP); }
      } else {
        if (ends[0] !== null) at.push((wl + waterClearance - ends[0]) / RAMP_SLOPE);
        if (ends[1] !== null) at.push(L - (wl + waterClearance - ends[1]) / RAMP_SLOPE);
      }
      const nearby = shared.filter(d => {
        for (let i = 2; i < p.length; i += 2) {
          const a = d.station(p[i - 2], p[i - 1]), b = d.station(p[i], p[i + 1]);
          if (Math.max(a, b) >= -5 && Math.min(a, b) <= d.length + 30 &&
            Math.min(Math.abs(d.offset(p[i], p[i + 1])), Math.abs(d.offset(p[i - 2], p[i - 1]))) <= d.hw + 6) return true;
        }
        return false;
      });
      // Přenes zlomy podélného profilu na vozovky a koleje, i když opačný směr nemá u nájezdu uzel.
      for (const d of nearby) for (let i = 1; i < n; i++) {
        const a = d.station(p[i * 2 - 2], p[i * 2 - 1]), b = d.station(p[i * 2], p[i * 2 + 1]);
        for (const s of [...d.breaks, d.breaks.at(-1)! + 25]) if ((s - a) * (s - b) < 0) at.push(cum[i - 1] + (cum[i] - cum[i - 1]) * (s - a) / (b - a));
      }
      if (it.id === rampId) for (let i = 1; i < n; i++) {
        const a = p[2 * i - 1], b = p[2 * i + 1];
        for (const [z] of rampLevels) if (a - z > 0.001 && z - b > 0.001) at.push(cum[i - 1] + (cum[i] - cum[i - 1]) * (a - z) / (a - b));
      }
      const stvaniceMerge = it.id === 115327088 ? 7.4 : null;
      if (stvaniceMerge !== null) at.push(stvaniceMerge);
      if (it.id === stvanicka.southBank) at.push(stvanicka.landing);
      if (it.id === stvanicka.north) at.push(L - stvanicka.landing);
      const tunnelEnd = ringDeckEnd(it.id);
      if (malovankaDeckAxis(it.id, it.p)) for (let d = 6; d < L; d += 6) at.push(d);
      if (tunnelEnd !== undefined) for (let d = 3; d < Math.min(RING_DECK_RANGE, L); d += 3) at.push(tunnelEnd ? L - d : d);
      // Protisměr začíná o 5,85 m dál. Na konci společného náspu musí
      // mít oba pásy stejnou výšku i na překryvu u středových svodidel.
      if (it.id === 1058830967) at.push(5.85);
      const join = DECK_JOINS.get(it.id);
      if (join) at.push(...joinBreak(p, L, join));
      if (at.length && !barrandov) {
        p = insertAlong(p, cum, at);
        n = p.length / 2;
        cum = cumLength(p);
        sample();
      }
      const heights = isCharles && charles
        ? hs.map((h, i) => Math.max(charles.height(p[i * 2], p[i * 2 + 1]), land[i] ? h + 0.3 : -Infinity))
        : deckHeights(cum, hs, land, wl, ends, waterClearance).map((h) => h + 0.15);
      // konec na srovnané ulici nábřeží leží přesně v její výšce, bez náběhové hrany
      if (!isCharles) for (const i of [0, n - 1]) heights[i] = landingAt(p[i * 2], p[i * 2 + 1]) ?? heights[i];
      for (let i = 0; i < n; i++) for (const d of nearby) {
        const x = p[i * 2], z = p[i * 2 + 1], s = d.station(x, z);
        // Krátké úseky před Palackého mostem leží celé na jeho předmostí, na smíchovské straně navazuje ulice.
        if (d.name === PALACKEHO && s > -8 && s < d.length + 6 && Math.abs(d.offset(x, z)) < 15) { heights[i] = d.height(s); continue; }
        const margin = Math.max(0, d.breaks[0] - s - 3, s - d.breaks.at(-1)! - 3, Math.abs(d.offset(x, z)) - d.hw - 2);
        const blend = Math.max(0, 1 - margin / 22);
        heights[i] += blend * (d.height(s) - heights[i]);
      }
      for (let i = 0; i < n; i++) {
        const y = hlavkuvNorthExit(it.id, p[i * 2], p[i * 2 + 1], terrain.waterLevelAsl);
        if (y !== undefined) heights[i] = y;
      }
      for (let i = 0; i < n; i++) {
        const y = okruhHeight(it.id, p[i * 2], p[i * 2 + 1], terrain.waterLevelAsl);
        // U ústí Mrázovky platí dosavadní výška, kde je vyšší (pod mosty tam drží průjezd).
        if (y !== undefined) heights[i] = tunnelEnd === undefined ? y : Math.max(y, heights[i]);
      }
      if (tunnelEnd !== undefined) for (let i = 0; i < n; i++) {
        heights[i] = ringDeckY(it.id, p[i * 2], p[i * 2 + 1], heights[i]);
        hs[i] = Math.min(hs[i], heights[i] - 0.45);
      }
      const malovanka = malovankaDeckHeights(it.id, cum, hs[0] + 0.15, hs[n - 1] + 0.15);
      if (malovanka) for (let i = 0; i < n; i++) heights[i] = malovanka[i];
      const cechWay = cech?.ids.has(it.id) ? cech : null;
      if (cechWay) for (let i = 0; i < n; i++) {
        heights[i] = cechWay.deckAt(p[2*i], p[2*i+1]) ?? heights[i];
      }
      const stefanik = this.stefanik?.ids.has(it.id);
      if (stefanik) for (let i = 0; i < n; i++) {
        heights[i] = this.stefanikDeckAt(p[2*i], p[2*i+1]) ?? hs[i];
      }
      // Karlův most má vlastní souvislý profil s nájezdy na břeh podle charlesPlan.
      // Minimální podjezd obecných mostů by nad krajní vodní buňkou vytvořil schod.
      if (overWater && !kampaNorthRoute && !(isCharles && charles)) for (let i = 0; i < n; i++) if (!land[i]) {
        heights[i] = Math.max(heights[i], wl + waterClearance + 0.15);
      }
      if (restoring) for (let i = 1; i < n; i++) {
        const ax = p[2 * i - 2], az = p[2 * i - 1], bx = p[2 * i], bz = p[2 * i + 1];
        const count = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
        for (let k = 0; k <= count; k++) {
          const t = k / count, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
          if (!terrain.water?.pool(x, z) || !cruiseCorridor(x, z)) continue;
          // Spodní líc desky je 1,4 m pod povrchem. Volný profil
          // musí vydržet i mezi vrcholy prodlouženého nájezdu.
          const minimum = terrain.waterLevelAt(x, z) + 6.7;
          heights[i - 1] = Math.max(heights[i - 1], minimum);
          heights[i] = Math.max(heights[i], minimum);
        }
      }
      const legiiSidewalk = it.id === 250682927 ? shared.find(d => d.name === LEGII) : undefined;
      if (legiiSidewalk) {
        // Severní chodník je na úrovni mostovky i tam, kde leží
        // za její zjednodušenou hranou. DMR pod obloukem je dno.
        for (let i = 0; i < n; i++) heights[i] = legiiSidewalk.height(legiiSidewalk.station(p[2 * i], p[2 * i + 1]));
        if (approachEnds[0]) heights[0] = hs[0] + 0.15;
      }
      const legiiCrossing = it.id === 1353634449 ? nearby.find(d => d.name === LEGII) : undefined;
      if (legiiCrossing) {
        for (let i = 0; i < n; i++) heights[i] = legiiCrossing.height(legiiCrossing.station(p[2 * i], p[2 * i + 1]));
      }
      if (shortCyclewayApproach && approachEnds[0]) heights[0] = hs[0];
      if (hlavkuvWestWalk && approachEnds[0]) {
        const north = nearby.find(d => d.name === HLAVKUV && d.surveyArm === 1);
        // U západního okraje už nájezd dosáhne společné úrovně, ještě před
        // překrytím půdorysů. DMR pod nájezdem zachycuje spodní břeh.
        const join = toLocal(50.0974603, 14.4368462); // uzel 5969101869
        const head = toLocal(50.0973423, 14.4369249); // uzel 386620220
        const vertexAt = ([x, z]: [number, number]) =>
          heights.findIndex((_, i) => Math.hypot(p[2 * i] - x, p[2 * i + 1] - z) < 0.25);
        const first = vertexAt(join), last = vertexAt(head);
        if (north && first > 0 && last >= first) {
          const y = north.height(north.station(p[2 * first], p[2 * first + 1]));
          for (let i = 0; i < first; i++) heights[i] = hs[0] + (y - hs[0]) * cum[i] / cum[first];
          for (let i = first; i <= last; i++) heights[i] = north.height(north.station(p[2 * i], p[2 * i + 1]));
        }
      }
      if (it.id === rampId) for (let i = 0; i < n; i++) heights[i] = rampLevel(p[2 * i + 1]);
      if (portServiceRoad) {
        if (approachEnds[0]) heights[0] = hs[0];
        if (approachEnds[1]) heights[n - 1] = hs[n - 1];
      }
      if (dockAccess && approachEnds[0] !== approachEnds[1]) {
        const bank = approachEnds[0] ? 0 : n - 1;
        const entrance = oldTownDock ? hs[bank] : hs[bank] + 0.15;
        const exit = floatingDeckHeight(wl);
        for (let i = 0; i < n; i++) {
          const t = cum[i] / (L || 1);
          heights[i] = entrance + (exit - entrance) * (bank === 0 ? t : 1 - t);
        }
      }
      // Ústí pěších lávek u schodů 144074224 má dosednout na chodník.
      if (it.id === 233309744) {
        // V ostrém ohybu se překrývají první dvě ramena lávky.
        heights[0] = hs[0] + 0.1;
        heights[1] = hs[1] + 0.1;
      }
      if (it.id === 144074230) heights[n - 1] = terrain.heightAt(p[2*n-2], p[2*n-1]) + 0.1;
      if (it.id === 40706224) {
        // Vltavská: až k zatáčce u (1147,7; −1124,9) se sjezd překrývá
        // s hlavním pásem. Teprve za ním sestoupí k původnímu konci na terénu.
        const split = 18.82, top = heights[0], fork = 192.32 - terrain.waterLevelAsl;
        const end = heights[n - 1];
        for (let i = 1; i < n - 1; i++) {
          const s = cum[i];
          heights[i] = s < split ? top + (fork - top) * s / split : fork + (end - fork) * (s - split) / (L - split);
        }
      }
      if (stvaniceMerge !== null) {
        // Spojka se překrývá s vedlejší rampou už před společným uzlem.
        // Vyrovnej výšky na začátku překryvu, aby hráč nepropadl pod desku.
        const entry = hs[0] + 0.15, merge = 6.04, exit = heights[n - 1];
        for (let i = 0; i < n; i++) {
          const s = cum[i];
          heights[i] = s <= stvaniceMerge
            ? entry + (merge - entry) * s / stvaniceMerge
            : merge + (exit - merge) * (s - stvaniceMerge) / (L - stvaniceMerge);
        }
      }
      // OSM 303049010 prochází pod druhým ramenem krytých schodů. DMR
      // měří zem pod schody, jejich směr je podle zaměření OSM vzhůru.
      // Výšku společné podesty odhadni z navazujícího bodu betonové lávky.
      if (it.id === 303049011 || it.id === 303049012) {
        const top = terrain.heightAt(-87.1, 2788.4) + 0.45;
        if (it.id === 303049012) heights[0] = top;
        else if (n === 4) {
          const first = cum[1], second = L - cum[2];
          heights[0] = hs[0];
          heights[1] = heights[2] = hs[0] + (top - hs[0]) * first / (first + second);
          heights[3] = top;
        }
      }
      // Uzel 3107027402 leží vedle vozovky na mostě. Terén v něm patří
      // spodní stezce 394315787, která pod všemi třemi větvemi pokračuje.
      if (it.id === 262281980 || it.id === 305974720) {
        const k = it.id === 262281980 ? n - 1 : 0;
        heights[k] = this.deckAt(p[2 * k], p[2 * k + 1]) ?? heights[k];
      }
      // Šikmá spojka leží od uzlu až do osy sjezdu na vozovce. Druhá,
      // šikmo skloněná deska by před koncem vozovky vytvořila schod.
      if (it.id === 305974710 && this.deckAt(p[0], p[1]) !== null && this.deckAt(p[2 * n - 2], p[2 * n - 1]) !== null) continue;
      stvanicka.applyProfile(it.id, p, cum, hs, heights);
      if (join) joinDeck(p, cum, heights, join, (x, z) => this.deckAt(x, z));
      applyDeckProfile(it.id, heights, hs);
      if (high) for (let i = 0; i < n; i++) heights[i] = high.heightAt(p[2 * i], p[2 * i + 1]);
      applyCrest(it.id, cum, heights, terrain.waterLevelAsl);
      applyJoint(it.id, p, cum, heights, terrain.waterLevelAsl);
      applyLine(it.id, p, heights, hs, terrain.waterLevelAsl);
      if (OKRUH_IDS.includes(it.id)) this.raised.push({ p, hw: it.w / 2 });
      const fill = okruhFill(it.id, p, heights);
      if (fill.length) fills.push([it.id, { p, hw: it.w / 2, approaches: [fill], stairs: [] }]);
      const bubny = bubnyRails.has(it.id);
      const bubnyStart = it.id === 1488042434 || it.id === 1124808860;
      const bubnyEnd = it.id === 1419167549 || it.id === 1124808859;
      if (bubny) {
        bubnyProfile(p, heights);
        // Kolej za čelem už sleduje terén. Půlkruh na konci by prodloužil
        // vodorovnou mostovku o další dva metry nad svahem.
        if (bubnyStart) heights[0] = terrain.heightAt(p[0], p[1]);
        if (bubnyEnd) heights[n - 1] = terrain.heightAt(p[2*n-2], p[2*n-1]);
      }
      // Uzel nad Jižní spojkou spojuje průběžný pás a odbočku. Terén v něm
      // patří spodní ulici, výška navazuje na sousední desku opačného směru.
      if (it.id === 1058830967) { heights[1] = 63.5; heights[n - 1] = 63.8; }
      if (it.id === 913591234 || it.id === 4844921) heights[0] = 63.8;
      if (barrandov) fitBarrandov(barrandov, heights, cum, hs);
      if (negrelli) negrelliProfile(it.id, p, heights, terrain);
      if (rokytka) rokytkaProfile(p, heights, terrain);
      if (nove) noveSpojeniProfile(p, heights, terrain);
      const roadStart = roadStarts.has(it.id), roadEnd = roadEnds.has(it.id);
      if (roadStart) heights[0] = hs[0] + 0.02;
      if (roadEnd) heights[n - 1] = hs[n - 1] + 0.02;
      // Nevytvářet samostatné krátké desky nad terénem: volný konec musí buď dosedat na břeh,
      // nebo se skutečně napojit na jinou mostovku. Nepodepřená OSM fragmentace se zahodí.
      const floatingEnd = !negrelli && !rokytka && !nove && !stefanik && !kampaNorthRoute && !isCharles && ([0, n - 1] as const).some((i, side) => {
        const x = p[i * 2], z = p[i * 2 + 1];
        const free = approachEnds[side] || (endCount.get(endKey(x, z)) === 1 && !touchesOtherDeck(it, x, z));
        // Konec trasy na mostě se společným profilem (Legií, Čechův, Hlávkův) nese sama jeho mostovka.
        const carried = nearby.some((d) => { const s = d.station(x, z); return s >= -5 && s <= d.length + 30 && Math.abs(d.offset(x, z)) <= d.hw; });
        if (!free || carried) return false;
        const grounded = kampaNorthRoute ? land[i] : physicalBank(x, z);
        return !grounded || !deckMeetsGround(heights[i], hs[i]);
      });
      if (floatingEnd && !restoring) {
        routes.push({ it, way, restoring: true });
        continue;
      }
      const patockova = patockovaProfile(it.id, heights, hs);
      // Sjezd u Vltavské má samostatné schody 144074224 vedle vozovky.
      // Přidaný dvoumetrový chodník by je překryl hranou desky.
      const hw = (it.id === 40706224 ? it.road ?? it.w : it.w) / 2 + highDeckWiden(it.id);
      if (restoring && dockAccess && !it.rail) for (const [i, inner] of [[0, 1], [n - 1, n - 2]]) {
        const ax = p[2 * i], az = p[2 * i + 1], h = heights[i];
        if ((physicalBank(ax, az) && deckMeetsGround(h, hs[i])) || touchesOtherDeck(it, ax, az)) continue;
        const dx = p[2 * inner] - ax, dz = p[2 * inner + 1] - az;
        const length = Math.hypot(dx, dz);
        if (length < 1e-6) continue;
        const landing = terrain.isWater(ax, az) && !cruiseCorridor(ax, az)
          ? floatingLanding(ax, az, dx, dz, h, hw) : null;
        const usableLanding = landing && !cruiseCorridor(landing.bx, landing.bz) ? landing : null;
        if (usableLanding) {
          const deck = { ...usableLanding, way, clipEndCap: true };
          this.addSeg(deck);
          deckGeo.push(gradedSlab(deck, 0.2));
          edges.push({ seg: deck, stone: false });
        }
        const end = usableLanding ?? { bx: ax, bz: az };
        const nx = dz * hw / length, nz = -dx * hw / length;
        const cap = { ax: end.bx + nx, az: end.bz + nz, bx: end.bx - nx, bz: end.bz - nz, ha: h, hb: h, hw: 0 };
        addOpenBridgeRail(railGeo, cap, 0);
        this.walls.push({ ax: cap.ax, az: cap.az, bx: cap.bx, bz: cap.bz, base: h, top: h + 1.1 });
      }
      const jirRamp = it.id === 1112129284 || it.id === 172909891;
      // Jižní spojka nad Záběhlickou: desky na zem nepřesahují a mají rovné podélné řezy.
      const zabehlicka = it.id === 12241788 || it.id === 12241790;
      const head = !it.rail && jiraskuv?.ids.has(it.id) ? jiraskuv : null;
      if (it.name) this.named.push({ name: it.name, pts: p,
        heights: head ? heights.map((h, i) => head.deckAt(p[2*i], p[2*i+1]) ?? h) : heights, hw });
      // Karlův most: pilíře a oblouky až po spojení úseků z OSM do jedné osy (níže), jinak pilíř po 36 m
      if (isCharles) charlesParts.push({ p, heights });
      // Půlkruhové přesahy desek by u ústí tunelu zasáhly pod cestu, která vede nad ním.
      for (const station of bubnyPiers.get(it.id) ?? []) {
        const q = lineAt(p, cum, heights, station);
        const x = q.x + 2.45 * q.az, z = q.z - 2.45 * q.ax;
        const bottom = terrain.heightAt(x, z) - 0.35, top = q.y - bubnyDepth;
        if (top < bottom + 0.7) continue;
        const halfWidth = 0.65;
        pierGeo.push(box(2 * halfWidth, top - bottom, 2 * halfWidth).translate(x, (top + bottom) / 2, z));
        pierGeo.push(box(7.8, 0.42, 1.4).rotateY(Math.atan2(q.ax, q.az)).translate(x, top - 0.1, z));
        this.supportAudit.push({ bridge: 'Bubny', source: 'generic', x, z, bottom, top, halfWidth });
        for (const d of [-halfWidth, halfWidth]) {
          this.walls.push({ ax: x - d, az: z - d, bx: x + d, bz: z - d, base: bottom, top },
            { ax: x + d, az: z - d, bx: x + d, bz: z + d, base: bottom, top });
        }
      }
      const defaultDepth = negrelli ? NEGRELLI_DEPTH : rokytka ? ROKYTKA_DEPTH : nove ? NOVE_SPOJENI_TRACK_DEPTH : bubny ? bubnyDepth : ringDeckSlab(it.id) ?? highDeckSlab(it.id) ?? (imperialIsland ? islandSlab : 1.4);
      const mouthCap = (i: number, end: 0 | 1) => tunnelEnd === end && (end ? L - cum[i + 1] : cum[i]) < hw + 4;
      for (let i = 0; i < n - 1; i++) {
        let joinPrevUx: number | undefined, joinPrevUz: number | undefined;
        if (i > 0 && !it.steps && !mouthCap(i, 0)) {
          const jx = p[i * 2] - p[(i - 1) * 2], jz = p[i * 2 + 1] - p[(i - 1) * 2 + 1];
          const jl = Math.hypot(jx, jz);
          if (jl > 1e-6) { joinPrevUx = jx / jl; joinPrevUz = jz / jl; }
        }
        const prevId = i === 0 ? DECK_PREDECESSORS.get(it.id) : undefined;
        if (prevId !== undefined) {
          const prev = items.find(r => r.id === prevId)?.p;
          if (prev && prev.length >= 4 && prev[prev.length - 2] === p[0] && prev[prev.length - 1] === p[1]) {
            const dx = p[0] - prev[prev.length - 4], dz = p[1] - prev[prev.length - 3];
            const length = Math.hypot(dx, dz);
            if (length > 0) { joinPrevUx = dx / length; joinPrevUz = dz / length; }
          }
        }
        let joinNextUx: number | undefined, joinNextUz: number | undefined;
        const nextId = i === n - 2 ? DECK_SUCCESSORS.get(it.id) : undefined;
        if (nextId !== undefined) {
          const next = items.find(r => r.id === nextId)?.p;
          if (next && next.length >= 4 && next[0] === p[p.length - 2] && next[1] === p[p.length - 1]) {
            const dx = next[2] - next[0], dz = next[3] - next[1];
            const length = Math.hypot(dx, dz);
            if (length > 0) { joinNextUx = dx / length; joinNextUz = dz / length; }
          }
        }
        if (i < n - 2 && !it.steps && !mouthCap(i, 1)) {
          const jx = p[(i + 2) * 2] - p[(i + 1) * 2], jz = p[(i + 2) * 2 + 1] - p[(i + 1) * 2 + 1];
          const jl = Math.hypot(jx, jz);
          if (jl > 1e-6) { joinNextUx = jx / jl; joinNextUz = jz / jl; }
        }
        const seg: DeckSeg = { ax: p[i * 2], az: p[i * 2 + 1], bx: p[i * 2 + 2], bz: p[i * 2 + 3], ha: heights[i], hb: heights[i + 1], hw: patockova ? patockovaHalfWidth(it.id, i) : hw, way, id: it.id, rail: it.rail && !it.tram,
          // U Vltavské nesmějí přesahy nájezdu a pěšiny překrýt úrovňový přechod.
          // U smíchovského portálu stoupá vozovka hned od konce mostu; koncový
          // půlkruh by pokračoval nízko pod ní a vytvořil skok v kolizi.
          clipStartCap: mouthCap(i, 0) || (roadStart && cum[i] < hw + 0.3) || i === 0 && (it.id === 303049011 || it.id === HLAVKUV_RAMP || it.id === rampId || it.id === 95598759 || it.id === 1112129284 || it.clipStartCap || ((portServiceRoad || hlavkuvWestWalk) && approachEnds[0])) || (it.id === 1112129284 && cum[i] < hw)
            // Širší díl nájezdu začíná za přechodem; jeho půlkruh by před ním držel neviditelnou desku 0,6 m nad zemí.
            || (it.id === HLAVKUV_RAMP && i === 1),
          clipEndCap: mouthCap(i, 1) || (roadEnd && L - cum[i+1] < hw + 0.3) || (it.id === rampId && L - cum[i+1] < hw + 0.3) || (it.id === 172909891 && L - cum[i + 1] < hw) || i === n - 2 && (it.id === HLAVKUV_WALK || it.id === 120699288 || (approachEnds[1] && (oldTownDock || portServiceRoad))),
          // U Valčíkovy končí schody na spodní pěšině 53804188 pouhých 1,46 m
          // od osy lávky. Opora končí na hraně chodníku bez římsy a přesahu.
          // Na náspu Kartouzské nese jen vozovka: po okraji desky by z pěšiny vedle šlo vyjít nahoru a na konci spadnout.
          supportHalfWidth: it.id === 458069646 && i >= n - 3 ? hw - bridgeWalk(it.w) : okruhFilled(it.id, p[i * 2]) ? it.w / 2 : undefined,
          joinPrevUx, joinPrevUz, joinNextUx, joinNextUz };
        if (i === 0 && COVERED_JOINTS.some(([, to]) => to === it.id)) seg.coverPrev = true;
        if (i === n - 2 && COVERED_JOINTS.some(([from]) => from === it.id)) seg.coverNext = true;
        // Kolej Rokytky začínající na zemi: půlkruhový přesah by držel jednu výšku nad klesajícím terénem.
        if (rokytka && i === 0 && seg.ha - terrain.heightAt(seg.ax, seg.az) < 0.05) seg.clipStartCap = true;
        if (rokytka && i === n - 2 && seg.hb - terrain.heightAt(seg.bx, seg.bz) < 0.05) seg.clipEndCap = true;
        if (bubnyStart && i === 0) seg.clipStartCap = true;
        // Kulatý přesah dílu u konce osy by za koncem nájezdu držel výšku desky nad zemí, která už klesá.
        if (highDeckClipped(it.id)) { if (i === 0) seg.clipStartCap = true; if (i === n - 2) seg.clipEndCap = true; }
        if (highDeckSlopedCaps(it.id)) seg.slopedCaps = true;
        if (highDeckFlatEnds(it.id)) {
          if (cum[i] < hw + 0.3 && highDeckFlatEnds(it.id, 'start')) seg.clipStartCap = true;
          if (L - cum[i + 1] < hw + 0.3 && highDeckFlatEnds(it.id, 'end')) seg.clipEndCap = true;
        }
        // Pod Krejcárkem: nájezd začíná na zemi vedle výše položené ulice; kde je zem nad deskou, platí zem.
        if (it.id === 25925537 && i === 1) seg.clipStartCap = true;
        if (it.id === 25925537 && i === 0) {
          // Půlmetrový přesah uzavře klín v ohybu k první části mostu.
          const length = Math.hypot(seg.bx - seg.ax, seg.bz - seg.az), over = .5 / length;
          const rect = rectDeckFloor({ ...seg, bx: seg.bx + (seg.bx - seg.ax) * over, bz: seg.bz + (seg.bz - seg.az) * over, hb: seg.hb + (seg.hb - seg.ha) * over });
          seg.floorAt = (x, z) => { const y = rect(x, z); return y === null || terrain.heightAt(x, z) > y + .02 ? null : y; };
        }
        if (bubnyEnd && i === n - 2) seg.clipEndCap = true;
        if (jirRamp) streetEnd(seg, it.id === 1112129284 ? i === 0 : i === n - 2, it.id === 1112129284, terrain, 'secondary');
        if (zabehlicka) {
          if (i === 0) seg.clipStartCap = true;
          if (i === n - 2) seg.clipEndCap = true;
        }
        if (barrandov) {
          seg.clipStartCap = i === 0;
          seg.clipEndCap = i === n - 2;
        }
        // Na mostě přes trať odděluje průběžné pásy nízký betonový pás.
        // Je součástí společné geometrie, mimo osy všech čtyř pruhů.
        if (it.id === 913591235) deckGeo.push(sideWall(seg, 7.35, 0.34, 1.05, -0.10, 0));
        // Pouze krajní pole nad podjezdem. Plná modelová tloušťka 1,4 m
        // by i pod správně položenou vozovkou nechala jen metr nad cestou.
        const overCycleway = (trojaSouthJoin || it.id === 238128780 || it.id === 238128781 ||
          it.id === 407680624 || it.id === 262281979) && Math.min(seg.az, seg.bz) < -2870;
        const slabDepth = overCycleway ? 0.20 : defaultDepth;
        const vltavskaMouth = it.id === 40706224 && i === n - 2
          ? vltavskaRoadEnd(seg, slabDepth, terrain, (x, z) => this.deckAt(x, z, undefined, it.id) ?? seg.ha)
          : undefined;
        if (vltavskaMouth) {
          seg.hb = vltavskaMouth.end;
          seg.floorAt = vltavskaMouth.height;
          deckGeo.push(...vltavskaMouth.body);
          const previous = lanes.at(-1);
          if (previous && previous.seg.id === seg.id && previous.seg.bx === seg.ax && previous.seg.bz === seg.az) {
            const { ux, uz } = deckFrame(seg.ax, seg.az, seg.bx, seg.bz);
            previous.end = { ux, uz, height: vltavskaMouth.height };
          }
        }
        if (overCycleway || bubny || negrelli || rokytka) seg.soffitAt = trojaSoffit(seg, slabDepth);
        if (seg.rail && RAIL_DECK_IDS.includes(it.id)) guardedRail.push(seg);
        // Pásy na estakádě jen nesou vlaky; vidět je společná deska (noveSpojeniViaduct.ts).
        if (nove) { this.addSeg(seg); continue; }
        if (seg.rail && stationTracks.includes(it.id)) {
          const pieces = station.get(it.id) ?? [];
          pieces.push(seg);
          station.set(it.id,pieces);
          continue;
        }
        if (cechWay) {
          // Žádné půlkruhové přesahy příčných spojek přes předmostí.
          if (it.tram) lanes.push({ seg, tram: true, profile: (x, z) => cechWay.deckAt(x, z) ?? terrain.heightAt(x, z) });
          continue;
        }
        if (it.id === KAMPA_NORTH && n === 2 && it.road === 5.5 && ends[0] !== null && ends[1] !== null && overWater) {
          const slab = segmentBox(seg, 1.4, 0);
          const ramps = kampaNorth(seg, slab, terrain, RAMP_SLOPE);
          if (ramps) {
            this.addSeg({ ...ramps.bounds, way, floorAt: ramps.floorAt });
            deckGeo.push(slab);
            // kladné odsazení parapetu je západ, v modelu mostku záporné
            for (const side of [1, -1] as const) {
              const [from, to] = ramps.span(side === 1 ? -1 : 1).map((s) => s / Math.hypot(seg.bx - seg.ax, seg.bz - seg.az));
              this.parapet(subSeg(seg, from, to), side * 3, 1.12);
            }
            for (const geo of ramps.paving) historicPieces.push({ geo, color: KAMPA_PAVING, far: true });
            kampaRails.push(...ramps.rails);
            stoneGeo.push(...ramps.guards);
            this.walls.push(...ramps.walls);
            continue;
          }
        }
        // Samotný asfalt a koleje sledují OSM, ale podélné pásy již nenesou vlastní desku ani parapet.
        const mx = (seg.ax + seg.bx) / 2, mz = (seg.az + seg.bz) / 2;
        const onShared = !it.steps && nearby.find(d => {
          if (d.name === PALACKEHO && d.station(mx, mz) > -8 && d.station(mx, mz) < 1 && Math.abs(d.offset(mx, mz)) < 15) return true;
          // Příčná pěší spojka celá na mostovce Legií je jen trasou přes vozovku,
          // ne druhou deskou, která by u Národního divadla zakryla kolejnice.
          if (d.name === LEGII && !it.rail && it.road === undefined &&
            [[seg.ax, seg.az], [seg.bx, seg.bz]].every(([x, z]) => {
              const s = d.station(x, z);
              return s >= d.breaks[0] && s <= d.length && Math.abs(d.offset(x, z)) <= d.hw;
            })) return true;
          return Math.abs(d.offset(mx, mz)) <= d.hw + 0.5 &&
            d.station(mx, mz) >= d.breaks[0] - 1 && d.station(mx, mz) <= d.breaks.at(-1)! + 1 &&
            Math.abs((seg.bx - seg.ax) * d.ux + (seg.bz - seg.az) * d.uz) > 0.88 * Math.hypot(seg.bx - seg.ax, seg.bz - seg.az);
        });
        if (onShared) {
          if (legiiSidewalk || hlavkuvWestWalk) {
            // Osa chodníku místy leží přesně na hraně
            // sdílené desky. Opora musí pokrýt celou šířku chodníku.
            const sidewalk = { ...seg, ha: seg.ha + 0.02, hb: seg.hb + 0.02 };
            this.addSeg(sidewalk);
            deckGeo.push(gradedSlab(sidewalk, 0.18, !legiiSidewalk));
            if (legiiSidewalk && i < n - 2 && Math.hypot(seg.bx + 623.3, seg.bz - 671.7) < 0.1) {
              // Pásy u lomu severního chodníku nemají společný příčný řez.
              const { bx: ox, bz: oz } = seg, y = sidewalk.hb;
              const a = deckFrame(seg.ax, seg.az, ox, oz);
              const b = deckFrame(ox, oz, p[2 * i + 4], p[2 * i + 5]);
              const side = Math.sign(a.ux * b.uz - a.uz * b.ux) * seg.hw;
              const ax = ox + a.uz * side, az = oz - a.ux * side;
              const bx = ox + b.uz * side, bz = oz - b.ux * side;
              deckGeo.push(wedgePrism(ox, oz, ax, az, bx, bz, y, 0.18));
              this.addSeg({
                ax: Math.min(ox, ax, bx), az: Math.min(oz, az, bz),
                bx: Math.max(ox, ax, bx), bz: Math.max(oz, az, bz),
                ha: y, hb: y, hw: 0, id: it.id,
                floorAt: triangleDeckFloor(ox, oz, ax, az, bx, bz, y),
              });
            }
          }
          if (onShared.name === MANES || onShared.name === PALACKEHO) {
            // Pásy v lomu sklonu končí přesně v řezu desky, bez přesahu. Vozovku Palackého mostu má model,
            // výchozí šířka 6,5 m z OSM by u obou směrů zakryla chodníky.
            const profile = (x: number, z: number) => onShared.height(onShared.station(x, z));
            if (it.road && onShared.name === MANES) lanes.push({ seg: { ...seg, hw: it.road / 2 }, tram: false, profile, overlap: 0 });
            // Kolejnice leží vedle osy, v oblouku by mezi díly bez přesahu zůstala na vnější straně mezera do 7 cm.
            if (it.tram) lanes.push({ seg, tram: true, profile, overlap: 0.05 });
            continue;
          }
          if (it.road && !onShared.historic) lanes.push({ seg: { ...seg, hw: it.road / 2 }, tram: false });
          if (it.tram) lanes.push({ seg, tram: true, profile: onShared.name === LEGII
            ? (x, z) => onShared.height(onShared.station(x, z)) : undefined });
          continue;
        }
        // U společné desky vynechat původní pásy, ale ponechat půdorysy pilířů.
        const original = head ? head.originalPart(seg) : seg;
        if (!stefanik && original) {
          const seg: DeckSeg = original;
          const zofinRoad = it.id === 185761530 && i === 0;
          const zofinWalk = i === n - 2 && (it.id === 1393111532 || it.id === 1393111533);
          const islandLanding = zofinRoad || zofinWalk ? zofinLanding(seg, terrain) : null;
          // Za hranou lávky pokračuje chodník. Přesah koncové desky by tam vytvořil schod.
          if (i === 0 && (it.id === stvanicka.northBank || it.id === stvanicka.island)) seg.clipStartCap = true;
          if (i === n - 2 && it.id === stvanicka.southBank) seg.clipEndCap = true;
          const surface = isCharles ? charlesPaving : deckGeo;
          const surfaceStart = surface.length;
          if (it.id === 303049011 || (it.id === 303049012 && i === 0)) {
            // OSM uvádí 2,5 m mezi madly. Rozměry sloupků a tloušťky jsou odhad.
            const rail = (a: DeckSeg, offset = 0) => {
              const { ux, uz, length } = deckFrame(a.ax, a.az, a.bx, a.bz);
              const ax = a.ax + uz * offset, az = a.az - ux * offset;
              const bx = a.bx + uz * offset, bz = a.bz - ux * offset;
              this.parapet(a, offset, 1);
              this.deckGuards.push({ ax, az, bx, bz, base: a.ha, endBase: a.hb,
                top: a.ha + 1, topB: a.hb + 1, id: -1, deckGuard: true });
              railGeo.push(gradedSlab({ ...a, ax, az, bx, bz, hw: 0.035, ha: a.ha + 1, hb: a.hb + 1 }, 0.07));
              const count = Math.ceil(length / 2);
              for (let k = 0; k <= count; k++) {
                const t = k / count;
                // Čela sloupků jsou skrytá ve stupních a v madle.
                const post = box(0.055, 1, 0.055);
                post.setIndex(Array.from(post.index!.array).filter((_, j) => j < 12 || j >= 24));
                railGeo.push(post.translate(ax + (bx - ax) * t,
                  a.ha + (a.hb - a.ha) * t + 0.45, az + (bz - az) * t));
              }
            };
            const support = (x: number, z: number) => {
              const base = terrain.heightAt(x, z) - 0.15, h = seg.ha - base;
              if (h > 0) {
                railGeo.push(box(0.12, h, 0.12).translate(x, base + h / 2, z));
                this.walls.push({ ax: x - 0.06, az: z, bx: x + 0.06, bz: z, base, top: seg.ha });
              }
            };
            if (it.id === 303049012) {
              // Lávka přesahuje k vnější hraně schodů. Jižní madlo začíná až za ústím ramene.
              const top = { ...seg, ax: seg.ax - 1.3, hw: 1.3, depth: 0.24, supportHalfWidth: 1.3 };
              this.addSeg(top);
              surface.push(gradedSlab(top, 0.24));
              rail(top, 1.3);
              rail(subSeg(top, 2.6 / Math.hypot(top.bx - top.ax, top.bz - top.az), 1), -1.3);
              rail({ ...top, az: top.az - 1.3, bx: top.ax, bz: top.az + 1.3, hb: top.ha });
              support(top.ax + 0.1, top.az - 1.2);
              support(top.ax + 0.1, top.az + 1.2);
            } else if (i === 1) {
              const mid = { ...seg, ax: seg.ax + 1.3, bx: seg.bx - 1.3, az: seg.az + 0.65, bz: seg.bz + 0.65,
                hw: 0.7, depth: 0.2, supportHalfWidth: 0.7, clipStartCap: true, clipEndCap: true };
              this.addSeg(mid);
              surface.push(gradedSlab(mid, 0.2));
              rail(mid, 0.7);
              for (const [x, z] of [[mid.ax, mid.az], [mid.bx, mid.bz]]) {
                rail({ ...mid, ax: x, bx: x, az: z - 0.7, bz: z + 0.7 });
                support(x, z + 0.55);
              }
            } else {
              const arm = { ...seg, hw: 1.3, depth: 0.25 };
              this.addSeg({ ...arm, stairAt: stairFloor(arm) });
              addStairSurface(surface, deckTreads, arm, 0.24);
              // Vnitřní madla končí před otočkou na společnou podestu.
              rail(arm, 1.3);
              const cut = 0.6 / Math.hypot(arm.bx - arm.ax, arm.bz - arm.az);
              rail(i === 0 ? subSeg(arm, 0, 1 - cut) : subSeg(arm, cut, 1), -1.3);
            }
            continue;
          }
          if (it.steps) {
            const stairAt = stairFloor(seg);
            this.addSeg(patockova ? { ...seg, floorAt: patockovaFloor(seg, stairAt), depth: 0.31 } : { ...seg, stairAt });
            addStairSurface(surface, isCharles ? pavingTreads : deckTreads, seg, patockova ? 0.3 : undefined);
          } else if (it.id === HLAVKUV_RAMP && i === 0 && it.road) {
            // U přechodu překrývá roh přidaného chodníku sestup pěšiny 628811876.
            // Za 1,4 m už je pěšina nad ním. Zachovat zbytek desky i osu vozovky.
            const { ux, uz, length } = deckFrame(seg.ax, seg.az, seg.bx, seg.bz);
            const split = 1.4 / length, shift = 0.65; // ubrat 1,3 m jen na straně pěšiny
            // Vozovka má jedinou průběžnou oporu i přímo ve švu obou dílů.
            const corner = { ...seg, hw: seg.hw - shift, ax: seg.ax + uz * shift, az: seg.az - ux * shift,
              bx: seg.bx + uz * shift, bz: seg.bz - ux * shift };
            const rest = { ...subSeg(seg, split, 1), clipStartCap: true };
            // roadwayAt čte osu z úseku s way. Posunutá deska je pouze opora chodníku.
            this.addSeg({ ...seg, hw: it.road / 2 });
            this.addSeg({ ...corner, way: undefined });
            this.addSeg({ ...rest, way: undefined });
            // Svislé čelo přesně ve švu kolize. Přesah 30 cm patří jen ke vzdálenému spoji.
            const wide = subSeg(seg, split, 1 + 0.3 / length);
            surface.push(gradedSlab(subSeg(corner, 0, split), slabDepth), gradedSlab(wide, slabDepth));
          } else {
            // U Vltavské jdou rovnoběžná ramena 142816864 a 144074230 jen 3,06 m od sebe.
            // Hranatá deska bez přesahu ±0,3 m a stejná obdélníková opora zabrání překryvu i prázdným rohům.
            const vltavskaParallel = (it.id === 142816864 && i === n - 2) || (it.id === 144074230 && (i === 0 || i === n - 2));
            // Podél zářezu se deska nekreslí, její široký okraj nesmí zůstat ani v kolizích.
            if (patockova) this.addSeg({ ...seg, floorAt: patockovaFloor(seg), depth: 0.3 });
            else if (vltavskaParallel) {
              this.addSeg({ ...seg, floorAt: rectDeckFloor(seg) });
              if (it.id === 142816864) vltavskaJoinEnd = { seg, depth: slabDepth };
              if (it.id === 144074230 && i === 0) vltavskaJoinStart = seg;
            }
            // Severní sjezd a navazující díl zasahují rezervou 30 cm do osy
            // koleje 238128781. Ubereme uvnitř 10 cm, vnější okraj se nepohne.
            else if (it.id === 238128780 && i < 2) {
              const { ux, uz } = deckFrame(seg.ax, seg.az, seg.bx, seg.bz);
              this.addSeg({ ...seg, hw: hw - 0.05, ax: seg.ax - uz * 0.05, az: seg.az + ux * 0.05,
                bx: seg.bx - uz * 0.05, bz: seg.bz + ux * 0.05 });
            } else if (islandLanding) this.addSeg({ ...seg, clipStartCap: zofinRoad, clipEndCap: zofinWalk });
            else this.addSeg(mouthCap(i, 0) || mouthCap(i, 1) ? { ...seg, hw: Math.min(hw, (it.road ?? it.w) / 2) } : seg);
            if (legiiCrossing) {
              // Příčná spojka sleduje podélný sklon i napříč svou šířkou.
              const slab = gradedSlab(seg, 0.18, false);
              const vertices = slab.getAttribute('position');
              const axis = deckFrame(seg.ax, seg.az, seg.bx, seg.bz);
              for (let vertex = 0; vertex < vertices.count; vertex++) {
                const x = vertices.getX(vertex), z = vertices.getZ(vertex);
                const along = Math.max(0, Math.min(1, axis.station(x, z) / axis.length));
                const center = seg.ha + (seg.hb - seg.ha) * along;
                const y = legiiCrossing.height(legiiCrossing.station(x, z));
                vertices.setY(vertex, vertices.getY(vertex) + y - center - 0.01);
              }
              slab.computeVertexNormals();
              surface.push(slab);
            } else if (zabehlicka || barrandov || vltavskaParallel || (roadStart && i === 0) || (roadEnd && i === n - 2)) surface.push(gradedSlab(seg, slabDepth));
            else if (islandLanding && zofinRoad) surface.push(gradedSlab(seg, slabDepth));
            else if (legiiSidewalk) surface.push(gradedSlab(seg, 0.18, false));
            else if (hlavkuvWestWalk || it.id === 476970516) surface.push(gradedSlab(seg, 0.3, false));
            else if (STVANICE_RAMP_DECKS.has(it.id)) surface.push(gradedSlab(seg, 0.3));
            else if (patockova) surface.push(gradedSlab(seg, 0.3, false));
            else if (jirRamp) {
              if (i === 0) jiraskuvRamp(p, heights, hw, it.id === 1112129284 ? 0 : n - 1, terrain, slabDepth, surface, asphaltGeo);
            }
            else if (it.id === 40706225) {
              hlavkuvShoulders.push(surface.length);
              surface.push(hlavkuvRampSlab(seg, slabDepth, (it.road ?? it.w) / 2, i === 0));
            }
            else if (RIBBON_LINKS.has(it.id)) {
              // Nájezd má v každém lomu jeden příčný řez. Oporu dál určují původní úseky.
              if (i === 0) surface.push(deckRibbon(p, heights, hw, slabDepth));
            }
            else if (!isCharles && !vltavskaMouth) {
              if (!isMalovankaDeck(it.id) && !highDecks.has(it.id)) {
                // U jižní lávky má čelo stejný příčný řez jako navazující nájezd.
                const slab = it.id === 1393111533 && islandLanding
                  ? gradedSlab(seg, slabDepth)
                  : mitred.has(it.id) && bentAt(seg) ? mitredSlab(seg, slabDepth)
                  : segmentBox(seg, slabDepth, 0);
                if (stvanicka.litDecks.has(it.id)) slab.userData.handrailLight = true;
                if (it.id === 995250142) hlavkuvSlabs.push(surface.length);
                surface.push(slab);
              } else if (i === 0) surface.push(deckRibbon(p, heights, hw, slabDepth));
            }
            if (islandLanding) {
              this.addSeg({ ...islandLanding, floorAt: rectDeckFloor(islandLanding) });
              surface.push(zofinRoad || it.id === 1393111532
                ? zofinLandingSlab(islandLanding, terrain)
                : gradedSlab(islandLanding, 0.18));
              if (zofinRoad && it.road) {
                asphaltGeo.push(topStrip(islandLanding, 0, it.road, BRIDGE_ASPHALT_LIFT, undefined, 0));
              }
            }
          }
          if (VLTAVSKA_SWITCHBACK.has(it.id)) {
            for (let k = surfaceStart; k < surface.length; k++) tintVltavskaTiles(surface[k], deckMat.color);
          }
          if (it.road && !isCharles) {
            const trojaEnd = (it.id === 173751818 || it.id === 238128780) && (i === 0 || i === n - 2) ? i === 0 : undefined;
            lanes.push({ seg: { ...seg, hw: it.road / 2 }, tram: false, trojaEnd,
              profile: vltavskaMouth ? (x, z) => vltavskaMouth.height(x, z) ?? seg.hb
                : jirRamp ? (x, z) => this.deckAt(x, z, undefined, it.id) ?? seg.ha : undefined,
              surface: vltavskaMouth?.asphalt });
          }
          if (handrailLitWalks.has(it.id) && !stvanicka.litDecks.has(it.id) && !it.steps) this.footbridgeLamps.push(...footbridgeLights(seg));
          if (it.tram) lanes.push({ seg, tram: true });
          if (it.id === 238128781 || it.id === 407680624) {
            // Obě osy jsou po směru jízdy, vnitřní hrana je vždy vlevo.
            const inner = tramEdges.get(it.id) ?? [];
            tramEdges.set(it.id, inner);
            const axis = deckFrame(seg.ax, seg.az, seg.bx, seg.bz);
            if (!i) inner.push([seg.ax + axis.uz * hw, seg.ha, seg.az - axis.ux * hw]);
            inner.push([seg.bx + axis.uz * hw, seg.hb, seg.bz - axis.ux * hw]);
            for (const start of [true, false]) {
              if (start ? i !== 0 : i !== n - 2) continue;
              const ramp = trojaTrack(seg, it.id, start, start ? seg.ha : seg.hb, (x, z) => terrain.heightAt(x, z));
              if (!ramp) continue;
              const { rows, rails, bounds, ux, uz } = ramp;
              this.addSeg(bounds);
              this.tramRamps.push(bounds.floorAt);
              if (start) inner.unshift(rows[2][2], rows[2][1]);
              else inner.push(rows[0][1], rows[0][2]);
              const up = rows[0].map(() => [0, 1, 0]);
              for (let j = 1; j < rows.length; j++) deckGeo.push(strip(rows[j - 1], rows[j], up));
              for (const [k, [a, b]] of rails.entries()) {
                const rail = strip(a, b, up);
                rail.userData.rail = { side: k ? 1 : -1, off: [HALF_GAUGE, HALF_GAUGE, TROJA_RAIL_END] } satisfies RailTag;
                trackGeo.push(rail);
              }
              for (const j of [0, 2]) {
                const side = rows[j], bottom = side.map(([x, y, z]) => [x, Math.min(terrain.heightAt(x, z), y) - 0.2, z]);
                deckGeo.push(strip(side, bottom, side.map(() => [(1 - j) * uz, 0, (j - 1) * ux])));
              }
            }
          }
          if (!it.rail) {
            // zábradlí / kamenný parapet; kromě Karlova mostu až po položení všech desek (níže)
            if (isCharles) {
              const off = hw - 0.25;
              // mezera v parapetu nad schodištěm na Kampu (strana 1 = normála (−az, ax), tj. záporné odsazení)
              const mid = (cum[i] + cum[i + 1]) / 2;
              const cut = gap && Math.abs(mid - gap.s) < CHARLES_GAP ? -gap.side : 0;
              if (gap) stairGap = { x: charles!.gap.x, z: charles!.gap.z, ox: charles!.gap.ox, oz: charles!.gap.oz };
              for (const o of [off, -off]) {
                if (Math.sign(o) === cut) continue;
                // Schody k Juditě protínají dva úseky severního parapetu.
                // Rozdělíme i krycí desku a hranu pro zachycení rukou.
                const axis = deckFrame(seg.ax, seg.az, seg.bx, seg.bz);
                const x = stairX(stairStart), center = axis.station(x, stairStart);
                const saska = Math.abs(axis.offset(SASKA_LANDING.gapX, SASKA_LANDING.gapZ) - o) < 0.75
                  && Math.abs(seg.ax - SASKA_LANDING.gapX) < 16;
                const openingCenter = saska ? axis.station(SASKA_LANDING.gapX, SASKA_LANDING.gapZ) : center;
                const half = saska ? SASKA_STAIR.hw + 0.23 : stairWidth / 2;
                const from = openingCenter - half, to = openingCenter + half;
                const opening = (saska || Math.abs(axis.offset(x, stairStart) - o) < 1) && from < axis.length && to > 0;
                const pieces = opening ? [
                  ...(from > 0 ? [subSeg(seg, 0, from / axis.length)] : []),
                  ...(to < axis.length ? [subSeg(seg, to / axis.length, 1)] : []),
                ] : [seg];
                for (const piece of pieces) {
                  this.charlesGuard(piece, o);
                  const overlap = opening ? 0 : 0.3;
                  stoneGeo.push(charlesPart(tinted(sideWall(piece, o, 1.1, 0.5, 0, overlap), CHARLES_STONE.wall)));
                  copingGeo.push(charlesPart(sideWall(piece, o, 0.14, 0.6, 1.1, overlap)));
                }
              }
            } else if (!barrandov || (i >= barrandov.start && i < barrandov.start + barrandov.profile.length - 1)) edges.push({ seg, stone: overWater && !lowDeck && !OPEN_BRIDGE_RAILS.has(it.id) });
          }
        }
        // pilíře ve vodě
        const len = Math.hypot(seg.bx - seg.ax, seg.bz - seg.az);
        const at: number[] = [];
        if (!isCharles && !imperialIsland) for (let s = 18; s < len; s += 36) at.push(s);
        for (const s of at) {
          const t = s / len;
          const x = seg.ax + (seg.bx - seg.ax) * t, z = seg.az + (seg.bz - seg.az) * t;
          if (!terrain.isWater(x, z)) continue;
          // Profilové mosty mají jednu sadu podpor bez ohledu na souběžnou vozovku, chodník či kolej.
          const owner = profiledOwnerAt(x, z);
          if (owner && (owner !== 'Štefánikův most' || this.stefanik)) continue;
          const y = head?.deckAt(x, z) ?? (stefanik ? this.stefanikDeckAt(x, z) : null) ?? seg.ha + (seg.hb - seg.ha) * t;
          // Pilíř končí pod skutečným dnem z herní DMR, ne v pevné hloubce pod hladinou.
          const bot = terrain.heightAt(x, z) - 0.25;
          const g = new THREE.BoxGeometry(hw * 2 + 1.5, y - 1.2 - bot, 4.5);
          g.rotateY(Math.atan2(seg.bx - seg.ax, seg.bz - seg.az) + Math.PI / 2);
          g.translate(x, (y - 1.2 + bot) / 2, z);
          pierGeo.push(g);
          this.supportAudit.push({ bridge: it.name ?? '', source: 'generic', x, z, bottom: bot, top: y - 1.2, halfWidth: hw + 0.75 });
          // obrys pilíře jako stěna kolize: loď ani plavec jím neproplují, po desce nad ním se chodí dál
          const ux = (seg.bx - seg.ax) / len, uz = (seg.bz - seg.az) / len, a = 2.25, c = hw + 0.75;
          const corners = [[a, c], [a, -c], [-a, -c], [-a, c]].map(([p, q]) => [x + ux * p - uz * q, z + uz * p + ux * q]);
          for (let k = 0; k < 4; k++) {
            const [p, q] = [corners[k], corners[(k + 1) % 4]];
            this.walls.push({ ax: p[0], az: p[1], bx: q[0], bz: q[1], base: bot, top: y - 1.2 });
          }
        }
      }
    }
    // Severní pěšina u Vltavské se zvedá na posledních metrech k pěšímu napojení 637630675.
    // Spojka končí na okraji desky 142816863 mimo jízdní pás.
    const northWalkX = 1169.6, northWalkZ = -1233.8;
    const northWalkEnd = this.roadDeckAt(northWalkX, northWalkZ, 142816863);
    if (northWalkEnd !== null) {
      const ax = 1166.3, az = -1235.48;
      const approach = {
        ax, az, bx: northWalkX, bz: northWalkZ,
        ha: terrain.heightAt(ax, az) + 0.02, hb: northWalkEnd, hw: 1.25,
      };
      this.addSeg({ ...approach, floorAt: rectDeckFloor(approach) });
      deckGeo.push(...vltavskaWalkPaving(approach, (x, z) => terrain.heightAt(x, z)));
    }
    // Východní nástup lávky 1393111532. DMR pod dlažbou zachycuje svah ke dnu řeky.
    const islandDeck = this.roadDeckAt(-544.48, 861.57, 1393111532);
    if (islandDeck !== null) {
      const hb = terrain.heightAt(-539.5, 860.09) + 0.04;
      const approach = { ax: -544.48, az: 861.57, bx: -539.5, bz: 860.09, ha: islandDeck, hb, hw: 1.25 };
      const side = { ax: -540.9, az: 860.5, bx: -542.6, bz: 856.2, hw: 1.25 };
      const support = quayApproach(approach, side, (x, z) => terrain.heightAt(x, z));
      this.islandApproachFloor = support.floorAt;
      deckGeo.push(support.top);
      pierGeo.push(support.wall);
    }
    const legiiApproach = shared.find(d => d.name === LEGII);
    if (legiiApproach && this.roadDeckAt(-604.28, 670.79, 250682927) !== null) {
      const height = (x: number, z: number) => legiiApproach.height(legiiApproach.station(x, z));
      const approach = legiiQuay((x, z) => terrain.heightAt(x, z), height, strip);
      this.legiiApproachFloor = approach.floorAt;
      deckGeo.push(...approach.top);
      pierGeo.push(...approach.wall);
      // U domku na východě severní chodník vybíhá mimo společnou desku.
      // Balustráda sleduje vnější hranu chodníku, až se napojí na korunu nábřeží.
      const edge = [
        [315.407, legiiApproach.hw - 0.25],
        [324.049, 9.84],
        [330.398, 9.88],
        [343.10, 9.98],
      ].map(([s, o]) => {
        const x = legiiApproach.ax + legiiApproach.ux * s + legiiApproach.uz * o;
        const z = legiiApproach.az + legiiApproach.uz * s - legiiApproach.ux * o;
        return { x, z, y: this.roadDeckAt(x, z, 250682927) ?? height(x, z) };
      });
      // Na nábřeží navazuje prostá zídka až k poslednímu poli zelené mříže.
      const quayStart = edge.length - 1;
      edge.push({ x: -604.34, z: 668.06, y: 5.51 }, { x: -604.37, z: 664.53, y: 5.51 });
      for (let i = 1; i < edge.length; i++) {
        const a = edge[i - 1], b = edge[i];
        const rail = { ax: a.x, az: a.z, bx: b.x, bz: b.z, ha: a.y, hb: b.y, hw: 0 };
        if (i <= quayStart) balusterGeo.push(...legiiParapet(rail, 0, strip, i === quayStart));
        else {
          // Patka zídky sleduje spád svislým bokem a sahá pod dlažbu.
          const wall = { ...rail, ha: rail.ha + LEGII_PARAPET, hb: rail.hb + LEGII_PARAPET, hw: 0.11 };
          stoneGeo.push(gradedSlab(wall, LEGII_PARAPET + 0.56));
        }
        this.parapet(rail, 0.25, LEGII_PARAPET);
        this.deckGuards.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z,
          base: a.y, endBase: b.y, top: a.y + LEGII_PARAPET, topB: b.y + LEGII_PARAPET, id: -1, deckGuard: true });
      }
    }
    // Spojka 1203900446 z cyklomostu zůstává podestou až k hornímu uzlu
    // schodiště 1203900447. Sestup začíná až za boční hranou mostovky.
    const ax = 3201.6, az = -2217.8, bx = 3203, bz = -2215;
    const cycleDeck = this.segsAt(ax, az).find(s => s.id === 38254384 && rectDeckFloor(s)(ax, az) !== null);
    let libenLanding: DeckSeg | undefined;
    if (cycleDeck) {
      const along = deckFrame(cycleDeck.ax, cycleDeck.az, cycleDeck.bx, cycleDeck.bz);
      const top = deckSurface(cycleDeck, ax, az, along.station(ax, az) / along.length);
      const landing = libenLanding = { id: 1203900446, ax, az, bx, bz, ha: top, hb: top, hw: .75, depth: .24 };
      const endX = 3207.6, endZ = -2206.9;
      // Ortofoto ČÚZK (WMS-ORTOFOTO, 50.107341 N, 14.466120 E) ukazuje úzký
      // betonový okraj u paty schodů. Výšku odvozujeme z DMR na souši,
      // protože bod OSM na hraně má v herním rastru výšku dna.
      const exitX = 3204.1, exitZ = endZ;
      const apronY = terrain.heightAt(exitX, exitZ) + .04;
      const apron = { ax: endX + .9, az: endZ, bx: exitX, bz: exitZ, ha: apronY, hb: apronY, hw: 1.35 };
      const stairs = { ...landing, id: 1203900447, ax: bx, az: bz, bx: endX, bz: endZ, hb: apronY };
      this.addSeg({ ...apron, floorAt: rectDeckFloor(apron), depth: .35 });
      deckGeo.push(gradedSlab(apron, .35));
      // Nízký blok dosedá na svah. Východní část líce kryje prostor pod deskou.
      const base = Math.min(terrain.heightAt(endX, endZ), apronY - .35);
      deckGeo.push(box(1.3, apronY - base - .32, 1.7)
        .translate(endX - .12, (apronY + base - .32) / 2, endZ));
      this.addSeg({ ...landing, floorAt: rectDeckFloor(landing) });
      this.addSeg({ ...stairs, floorAt: stairFloor(stairs, .3, .18) });
      // Na společném nástupu nekresli druhou plochu přes povrch cyklomostu.
      const border = cycleDeck.hw;
      const side = Math.sign(along.offset(bx, bz));
      const trim = (edge: number, x: number, z: number) =>
        (side * edge - along.offset(x, z)) / (along.offset(bx, bz) - along.offset(ax, az));
      // Přisuň obě nástupní hrany zvlášť, protože podesta vybíhá z mostu šikmo.
      const surface = gradedSlab(landing, landing.depth);
      const vertices = surface.getAttribute('position');
      const path = deckFrame(ax, az, bx, bz);
      for (let i = 0; i < vertices.count; i++) {
        const x = vertices.getX(i), z = vertices.getZ(i);
        if (path.station(x, z) > path.length / 2) continue;
        const t = trim(border, x, z);
        const px = x + (bx - ax) * t, pz = z + (bz - az) * t;
        const height = deckSurface(cycleDeck, px, pz, along.station(px, pz) / along.length);
        vertices.setXYZ(i, px, vertices.getY(i) + height - top, pz);
      }
      surface.computeVertexNormals();
      deckGeo.push(surface);
      addStairSurface(deckGeo, deckTreads, stairs, stairs.depth, .3, .18);
      for (const part of [landing, stairs]) {
        const { ux, uz } = deckFrame(part.ax, part.az, part.bx, part.bz);
        for (const edge of [-1, 1]) {
          const off = edge * part.hw;
          // Madlo začíná až v otvoru původního zábradlí, který je 25 cm od hrany.
          const start = part === landing ? trim(border - .25, ax + uz * off, az - ux * off) : 0;
          const rail = subSeg(part, start, 1);
          addOpenBridgeRail(railGeo, rail, off, 1.8, true);
          this.deckGuards.push({
            ax: rail.ax + uz * off, az: rail.az - ux * off, bx: rail.bx + uz * off, bz: rail.bz - ux * off,
            base: rail.ha, endBase: rail.hb, top: rail.ha + 1, topB: rail.hb + 1, deckGuard: true, id: -1,
          });
        }
      }
      // Od schodů se uhýbá k suchému svahu na západě. U vody je okraj krytý.
      const apronGuard = (ax: number, az: number, bx: number, bz: number) => {
        const rail = { ax, az, bx, bz, ha: apronY, hb: apronY, hw: 0 };
        addOpenBridgeRail(railGeo, rail, 0, 1.8, true);
        this.deckGuards.push({ ax, az, bx, bz, base: apronY, top: apronY + 1, deckGuard: true, id: -1 });
      };
      apronGuard(apron.ax, endZ - apron.hw, apron.ax, endZ + apron.hw);
      apronGuard(apron.ax, endZ + apron.hw, exitX, endZ + apron.hw);
      apronGuard(exitX, endZ - apron.hw, endX - 1.65, endZ - apron.hw);
    }
    if (vltavskaJoinEnd && vltavskaJoinStart) {
      const a = vltavskaJoinEnd.seg, b = vltavskaJoinStart, fa = deckFrame(a.ax, a.az, a.bx, a.bz), fb = deckFrame(b.ax, b.az, b.bx, b.bz);
      const side = Math.sign(fa.ux * fb.uz - fa.uz * fb.ux);
      if (side !== 0) {
        const ox = a.bx, oz = a.bz, y = a.hb;
        const ax = ox + fa.uz * side * a.hw, az = oz - fa.ux * side * a.hw;
        const bx = ox + fb.uz * side * b.hw, bz = oz - fb.ux * side * b.hw;
        deckGeo.push(wedgePrism(ox, oz, ax, az, bx, bz, y, vltavskaJoinEnd.depth));
        this.addSeg({
          ax: Math.min(ox, ax, bx), az: Math.min(oz, az, bz), bx: Math.max(ox, ax, bx), bz: Math.max(oz, az, bz),
          ha: y, hb: y, hw: 0, way: b.way, id: b.id,
          floorAt: triangleDeckFloor(ox, oz, ax, az, bx, bz, y),
        });
      }
    }
    // Rozplet nad Strakonickou. Patky jsou mezi spodními cestami, jednou
    // pro celý rozplet i tam, kde se desky sousedních pásů překrývají.
    if (world.bridges.some(r => r.id === 4087937 && r.bridge && !r.tunnel)) {
      const halfWidth = 0.8;
      for (const [x, z] of [[-1073.4, 5247.8], [-1078, 5255], [-1052.8, 5251.5], [-1062.5, 5272], [-1067, 5284]]) {
        const deck = this.deckAt(x, z, 17); // bez vyšší rampy
        const bottom = terrain.heightAt(x, z) - 0.5;
        if (deck === null || deck < bottom + 2 || terrain.isWater(x, z)) continue;
        const top = deck - 1.2;
        pierGeo.push(new THREE.BoxGeometry(2 * halfWidth, top - bottom, 2 * halfWidth).translate(x, (top + bottom) / 2, z));
        this.supportAudit.push({ bridge: 'Rozplet nad Strakonickou', source: 'generic', x, z, bottom, top, halfWidth });
        for (const d of [-halfWidth, halfWidth]) {
          this.walls.push({ ax: x - d, az: z - d, bx: x + d, bz: z - d, base: bottom, top },
            { ax: x + d, az: z - d, bx: x + d, bz: z + d, base: bottom, top });
        }
      }
    }
    if (world.bridges.some(r => r.id === 1327951157 && r.bridge && !r.tunnel)) {
      const top = (x: number, z: number) => upperHeight(z, terrain.heightAt(x, z));
      this.addSeg({ ax: -1085, az: 4986, bx: -1009, bz: 5070, hw: 0, ha: 0, hb: 0, depth: strakonickaDepth,
        floorAt: (x,z) => onUpperRoad(x,z) ? top(x,z) : null });
      for (const { points, offset } of strakonickaGuardAxes()) {
        const edge = offsetEdge(points, offset);
        for (let i = 1; i < edge.length; i++) {
          const [ax, az] = edge[i - 1], [bx, bz] = edge[i];
          const ha = top(ax, az) + 0.06, hb = top(bx, bz) + 0.06;
          const guard = { ax, az, bx, bz, ha, hb, hw: 0 };
          addOpenBridgeRail(railGeo, guard, 0);
          this.deckGuards.push({ ax, az, bx, bz, base: ha, endBase: hb, top: ha + 1, topB: hb + 1, deckGuard: true, id: -1 });
        }
      }
    }
    const stairLandings = new Map<number, DeckSeg[]>();
    for (const pier of items.some((it) => highDeckClipped(it.id)) ? LINE_PIERS : []) {
      const y = this.deckAt(pier.x, pier.z), bottom = terrain.heightAt(pier.x, pier.z) - .25;
      if (y === null) continue;
      const top = y - .8, a = pier.along / 2, c = pier.across / 2;
      pierGeo.push(box(pier.along, top - bottom, pier.across).translate(pier.x, (top + bottom) / 2, pier.z));
      this.supportAudit.push({ bridge: 'Most nad Strakonickou', source: 'generic', x: pier.x, z: pier.z, bottom, top, halfWidth: c });
      const corners = [[-a, -c], [a, -c], [a, c], [-a, c]].map(([dx, dz]) => [pier.x + dx, pier.z + dz]);
      for (let k = 0; k < 4; k++) {
        const [ax, az] = corners[k], [bx, bz] = corners[(k + 1) % 4];
        this.walls.push({ ax, az, bx, bz, base: bottom, top });
      }
    }
    for (const [id, high] of [...highDecks, ...fills]) {
      const { hw } = high;
      // Plné prosté opěry pod nájezdy; rozpětí nad ulicí a chodníky zůstává volné.
      for (const pieces of high.approaches) {
        // Opěry kreslí pás se společnými rohy v lomech osy, zvlášť pro každý souvislý úsek; kolize zůstávají po dílech.
        const runs: { piece: (typeof pieces)[number]; base: number }[][] = [[]];
        for (const [k, piece] of pieces.entries()) {
          const length = Math.hypot(piece.bx - piece.ax, piece.bz - piece.az);
          if (length < 1e-3) continue;
          const nx = (piece.bz - piece.az) / length, nz = (piece.ax - piece.bx) / length, half = hw - .1;
          const grounds = [-half, half].flatMap((o) => [terrain.heightAt(piece.ax + nx * o, piece.az + nz * o), terrain.heightAt(piece.bx + nx * o, piece.bz + nz * o)]);
          const base = Math.min(...grounds) - .3, top = Math.max(piece.ha, piece.hb) - .4;
          if (top - base < .4 || piece.open) { runs.push([]); continue; }
          runs[runs.length - 1].push({ piece, base });
          // Bok i čelo zastaví až po líc desky; kde je na dosah kroku, dá se na nájezd vejít ze svahu.
          const wall = Math.min(piece.ha, piece.hb) - .25;
          if (wall - base < .55) continue;
          for (const o of [-half, half]) this.walls.push({ ax: piece.ax + nx * o, az: piece.az + nz * o, bx: piece.bx + nx * o, bz: piece.bz + nz * o, base, top: wall, ramp: true });
          if (k === 0) this.walls.push({ ax: piece.ax - nx * half, az: piece.az - nz * half, bx: piece.ax + nx * half, bz: piece.az + nz * half, base, top: wall, ramp: true });
        }
        for (const run of runs) {
          if (!run.length) continue;
          const line = [run[0].piece.ax, run[0].piece.az, ...run.flatMap(({ piece }) => [piece.bx, piece.bz])];
          const tops = [run[0].piece.ha, ...run.map(({ piece }) => piece.hb)].map((h) => h - .4);
          const floor = Math.min(...run.map(({ base }) => base));
          pierGeo.push(deckRibbon(line, tops, hw - .1, tops.map((h) => Math.max(.05, h - floor))));
        }
      }
      // Rampa pěšiny: jeden pás s povrchem cesty, zábradlí jen tam, kde mimo nájezd ční víc než půl metru nad zemí.
      const ramps = new Map<number, typeof high.stairs>();
      for (const flight of high.stairs) if (flight.ramp) ramps.set(flight.id, [...ramps.get(flight.id) ?? [], flight]);
      for (const flights of ramps.values()) {
        const line = [flights[0].ax, flights[0].az, ...flights.flatMap((f) => [f.bx, f.bz])];
        const heights = [flights[0].ha, ...flights.map((f) => f.hb)];
        const thick = heights.map((h, i) => Math.max(.3, h - terrain.heightAt(line[2 * i], line[2 * i + 1]) + .3));
        stoneGeo.push(deckRibbon(line, heights, .65, thick));
        stoneGeo.push(tinted(deckRibbon(line, heights.map((h) => h + .02), .65, .06), new THREE.Color('#b7a88f')));
        const axis = new Polyline(high.p);
        // Zábradlí začíná 1,2 m před uzlem rampy, aby navázalo na konec parapetu.
        const start = flights[0], u = deckFrame(start.ax, start.az, start.bx, start.bz);
        const runs = [{ ...start, ax: start.ax - u.ux * 1.2, az: start.az - u.uz * 1.2, bx: start.ax, bz: start.az, hb: start.ha }, ...flights];
        for (const [i, flight] of runs.entries()) {
          const seg: DeckSeg = { ...flight, hw: .65 };
          const before = runs[i - 1], after = runs[i + 1];
          if (before) { const f = deckFrame(before.ax, before.az, before.bx, before.bz); seg.joinPrevUx = f.ux; seg.joinPrevUz = f.uz; }
          if (after) { const f = deckFrame(after.ax, after.az, after.bx, after.bz); seg.joinNextUx = f.ux; seg.joinNextUz = f.uz; }
          const parts = Math.ceil(Math.hypot(seg.bx - seg.ax, seg.bz - seg.az) / .5);
          for (let k = 0; k < parts; k++) for (const o of [-seg.hw, seg.hw]) {
            const edge = joinedParapet(seg, k / parts, (k + 1) / parts, o);
            const x = (edge.ax + edge.bx) / 2, z = (edge.az + edge.bz) / 2;
            if (axis.project(x, z).d <= hw - .3 || (edge.ha + edge.hb) / 2 - terrain.heightAt(x, z) <= .5) continue;
            addOpenBridgeRail(railGeo, edge, 0, 1.8, true);
            this.deckGuards.push({ ax: edge.ax, az: edge.az, bx: edge.bx, bz: edge.bz,
              base: edge.ha, endBase: edge.hb, top: edge.ha + 1, topB: edge.hb + 1, deckGuard: true, id: -1 });
          }
        }
      }
      for (const rail of high.rails ?? []) {
        addOpenBridgeRail(railGeo, { ...rail, hw: 0 }, 0, 1.8, true);
        this.deckGuards.push({ ax: rail.ax, az: rail.az, bx: rail.bx, bz: rail.bz, base: rail.ha, endBase: rail.hb,
          top: rail.ha + 1, topB: rail.hb + 1, deckGuard: true, id: -1 });
      }
      for (const flight of high.stairs) {
        // Rampa pěšiny jde skoro podél parapetu, s plnou šířkou schodů by otvor vyšel zbytečně dlouhý.
        const stair = { ...flight, hw: flight.ramp ? .65 : HIGH_DECK_STAIR_HW };
        stairLandings.set(id, [...stairLandings.get(id) ?? [], stair]);
        // Rampa má v kolizích i v kresbě jednu spojitou šikmou plochu, schody stupně.
        this.addSeg({ ...stair, depth: .28, floorAt: stair.ramp ? rectDeckFloor(stair) : stairFloor(stair, .3, .17) });
        if (!stair.ramp) for (const step of stairTreads(stair, .3, .17)) {
          // Zem napříč schody bývá ve svahu: pata zdi musí pod terén na obou bocích, jinak mezi zuby prosvítá.
          const { ux: sx, uz: sz } = deckFrame(step.ax, step.az, step.bx, step.bz);
          const ground = Math.min(...[-stair.hw, 0, stair.hw].flatMap((o) => [terrain.heightAt(step.ax + sz * o, step.az - sx * o),
            terrain.heightAt(step.bx + sz * o, step.bz - sx * o)]));
          pierGeo.push(gradedSlab(step, Math.max(.3, Math.max(step.ha, step.hb) - ground + .6)));
        }
        const { ux, uz } = deckFrame(stair.ax, stair.az, stair.bx, stair.bz);
        // Podesta vyplní klín mezi hranou desky a šikmým prvním stupněm.
        const reach = Math.max(...stair.back);
        const landing = { ...stair, ax: stair.ax - ux * reach, az: stair.az - uz * reach, bx: stair.ax, bz: stair.az, hb: stair.ha };
        if (reach > 0) {
          this.addSeg({ ...landing, depth: .28, floorAt: rectDeckFloor(landing) });
          pierGeo.push(gradedSlab({ ...landing, ha: stair.ha - .01, hb: stair.ha - .01 }, .28));
        }
        for (const [k, o] of stair.ramp ? [] : [-stair.hw, stair.hw].entries()) {
          const back = stair.back[k];
          const parts = [stair, ...(back > 0 ? [{ ...landing, ax: stair.ax - ux * back, az: stair.az - uz * back }] : [])];
          for (const part of parts) {
            addOpenBridgeRail(railGeo, part, o, 1.8, true);
            this.deckGuards.push({ ax: part.ax + uz * o, az: part.az - ux * o, bx: part.bx + uz * o, bz: part.bz - ux * o,
              base: part.ha, endBase: part.hb, top: part.ha + 1, topB: part.hb + 1, deckGuard: true, id: -1 });
          }
        }
      }
    }
    // Schody 163367300 od Chotkových sadů dosahují až k chodníku
    // 163367304. DMR na posledních metrech zachycuje svah pod lávkou.
    if (items.some(r => r.id === 163367304 && Math.hypot(r.p[0] + 1043.7, r.p[1] + 568.9) < .02)) {
      const top = this.roadDeckAt(-1043.7, -568.9, 163367304);
      const bottom = ground(-1044.4, -574.6);
      if (top !== null && Math.abs(top - 32.60) < .15 && Math.abs(bottom - 29.11) < .15) {
        const stairs = { ax: -1043.855, az: -570.18, bx: -1044.4, bz: -574.6,
          ha: top - .025, hb: bottom + .05, hw: 1.25, id: 163367300 };
        stairLandings.set(163367304, [stairs]);
        this.addSeg({ ...stairs, floorAt: stairFloor(stairs, .3, .18), depth: .28 });
        addStairSurface(deckGeo, deckTreads, stairs, .27, .3, .18);
      }
    }
    // Horní rameno schodů 1256320419 navazuje na zvýšenou cyklostezku
    // u Barrandovského mostu. Mezi patou a deskou v DMR chybějí stupně.
    const barrandovStairTop = this.roadDeckAt(-1045.6, 5168.1, 26226905);
    if (barrandovStairTop !== null && Math.abs(barrandovStairTop - 13) < .15) {
      const bottom = ground(-1037.8, 5170.7);
      if (Math.abs(bottom - 8.78) < .15) {
        const stairs = { ax: -1044.45, az: 5168.48, bx: -1037.8, bz: 5170.7,
          ha: barrandovStairTop - .035, hb: bottom + .05, hw: 1.1, id: 1256320419 };
        stairLandings.set(26226905, [stairs]);
        this.addSeg({ ...stairs, floorAt: stairFloor(stairs, .3, .18), depth: .28 });
        addStairSurface(deckGeo, deckTreads, stairs, .27, .3, .18);
      }
    }
    this.prubezna = stationDeck(station);
    if (this.prubezna) {
      deckGeo.push(this.prubezna.geometry);
      this.addSeg({ ax: 5878, az: 2794, bx: 5978, bz: 2856, hw: 0, ha: 0, hb: 0, floorAt: this.prubezna.floorAt });
    } else for (const pieces of station.values()) for (const s of pieces) {
      this.addSeg(s);
      deckGeo.push(segmentBox(s,1.4,0));
    }
    // Pěšina 921680819 končí u stanice Vyšehrad 0,7 m pod hranou lávky 921985769: obecné schody místo schodu,
    // celé mezi vozovkou a lávkou. Před stavbou zábradlí, ať se parapet lávky v jejich ústí otevře.
    const lipZ = 2735.5, lip = this.segsAt(734, lipZ).some((q) => q.id === 921985769) ? this.deckAt(734, lipZ) : null;
    if (lip !== null) {
      const at = { ax: 734, bx: 734, hw: 1.25 };
      const flight = { ...at, az: 2732.7, bz: 2734.45, ha: terrain.heightAt(734, 2732.7), hb: lip };
      const landing = { ...at, az: 2734.45, bz: lipZ + .25, ha: lip, hb: lip };
      this.addSeg({ ...flight, depth: .3, floorAt: stairFloor(flight, .3, .17) });
      this.addSeg({ ...landing, depth: .3, floorAt: rectDeckFloor(landing) });
      // Plné stupně až do země, ať z boku nevisí žádná hrana.
      for (const step of [...stairTreads(flight, .3, .17), landing]) deckGeo.push(gradedSlab(step, 1.5));
    }
    const negrelliStone = negrelliMasonry(terrain, (x, z) => this.deckAt(x, z), this.walls,
      (x, z, bottom, top, halfWidth) => this.supportAudit.push({ bridge: 'Negrelliho viadukt', source: 'generic', x, z, bottom, top, halfWidth }),
      world.bridgeRails.filter(r => negrelliRails.has(r.id)).map(r => ({ id: r.id, p: curveBridgeRail(r).p })));
    // Po opravě je zdivo Negrelliho viaduktu světlé; společný kámen ostatních mostů se nemění.
    for (const g of [...negrelliStone.piers, ...negrelliStone.parapets]) tinted(g, NEGRELLI_STONE);
    pierGeo.push(...negrelliStone.piers);
    stoneGeo.push(...negrelliStone.parapets);
    if (world.bridgeRails.some(r => r.id === 13139725)) {
      const rokytkaStone = rokytkaMasonry(terrain, (x, z) => this.deckAt(x, z), this.walls,
        (x, z, bottom, top, halfWidth) => this.supportAudit.push({ bridge: 'Estakáda přes Rokytku', source: 'generic', x, z, bottom, top, halfWidth }),
        [...world.bridgeRails.filter(r => rokytkaRails.has(r.id)).map(r => ({ id: r.id, p: curveBridgeRail(r).p })), ...rokytkaTracks]);
      // Moderní betonová stavba: hladká šeď, kvádry kreslí shader jen na barvu kamene.
      for (const g of [...rokytkaStone.piers, ...rokytkaStone.parapets]) tinted(g, ROKYTKA_CONCRETE);
      pierGeo.push(...rokytkaStone.piers);
      stoneGeo.push(...rokytkaStone.parapets);
    }
    if (seifertova) {
      const bundle = [...world.bridgeRails.filter(r => seifertovaRails.has(r.id)).map(r => ({ id: r.id, p: curveBridgeRail(r).p })), ...seifertovaTracks];
      const { body, bed } = seifertovaMasonry(terrain, this.walls, bundle);
      const level = SEIFERTOVA_LEVEL - terrain.waterLevelAsl;
      for (const floor of seifertovaFloors(terrain, bundle)) this.addSeg({ ...floor, ha: level, hb: level, hw: 0, id: SEIFERTOVA_ANCHOR });
      // Moderní stavba: hladká šeď bez detailu (#1805).
      pierGeo.push(tinted(body, new THREE.Color('#a9a7a2')));
      // Horní líc je štěrkové lože jako v kolejišti.
      pierGeo.push(tinted(bed, new THREE.Color('#635e57')));
    }
    if (noveSpojeni) {
      const low = noveSpojeniLow(terrain);
      const { body, bed } = noveSpojeniMasonry(terrain, this.walls, this.solids, low);
      const deck = noveSpojeniLevel(terrain);
      for (const floor of noveSpojeniFloors(terrain, low)) this.addSeg({ ...floor, ha: deck, hb: deck, hw: 0, id: NOVE_SPOJENI_ANCHOR });
      pierGeo.push(tinted(body, new THREE.Color('#a9a7a2')), tinted(bed, new THREE.Color('#635e57')));
    }
    // parapety a zábradlí jen na vnějších hranách mostovky složené ze souběžných cest (směry, chodníky, cyklopruhy)
    const near = (x: number, z: number) => this.segsAt(x, z);
    const plates = MALOVANKA_PLATES.filter(() => items.some((it) => it.id === 52069165)).map((plate) => {
      const grid = plateGrid(plate, (x, z) => terrain.heightAt(x, z));
      return { plate, grid, floor: plateFloor(plate, grid) };
    });
    const plateAt = (x: number, z: number) => plates.reduce<number | null>((y, p) => y ?? p.floor(x, z), null);
    const stairIds = new Set([...stairLandings.values()].flat().map(s => s.id));
    const railNear = (x: number, z: number) => near(x, z).filter(s => !stairIds.has(s.id));
    const railEdge = (seg: DeckSeg, side: 1 | -1): [number, number][] => {
      const asphaltWidth = (o: DeckSeg) => (items[o.way ?? -1]?.road ?? 0) / 2;
      const isLiben = seg.id === 38254384 && libenLanding !== undefined;
      const landings = isLiben ? [libenLanding!] : stairLandings.get(seg.id ?? 0) ?? [];
      if (!landings.length) return outerEdge(seg, side, railNear, asphaltWidth);
      const axis = deckFrame(seg.ax, seg.az, seg.bx, seg.bz);
      const off = side * (seg.hw - .25);
      const x = seg.ax + axis.uz * off, z = seg.az - axis.ux * off;
      const from = outerEdge(seg, side, isLiben ? (a, b) => railNear(a, b).filter(o => o.id !== 1203900446) : railNear, asphaltWidth);
      return landings.reduce((parts, landing) => {
      const path = deckFrame(landing.ax, landing.az, landing.bx, landing.bz);
      const skew = path.offset(x + axis.ux, z + axis.uz) - path.offset(x, z);
      if (Math.abs(skew) < .001) return parts;
      const centre = -path.offset(x, z) / skew;
      const toLanding = path.station(x + axis.ux * centre, z + axis.uz * centre);
      // Parapet je odsazený do desky, ústí schodů leží trochu před jeho osou.
      if (toLanding < (isLiben ? 0 : -.8) || toLanding > (isLiben || (landing as { ramp?: boolean }).ramp ? path.length : 1)) return parts;
      const half = landing.hw / Math.abs(skew) + (isLiben ? .16 : 0);
      const lo = (centre - half) / axis.length, hi = (centre + half) / axis.length;
      return parts.flatMap(([a, b]) => {
        if (hi <= a || lo >= b) return [[a, b]];
        const pieces: [number, number][] = [];
        if (a < lo) pieces.push([a, lo]);
        if (hi < b) pieces.push([hi, b]);
        return pieces;
      });
      }, from);
    };
    const hlavkuvEdges: { seg: DeckSeg; from: number; to: number; offset: number; side: 1 | -1 }[] = [];
    const opposite = SHARED_MEDIAN.opposite.flatMap((id) => {
      const road = world.bridges.find((r) => r.id === id);
      return road ? [new Polyline(Array.from(road.p))] : [];
    });
    /** strana desky, za kterou leží protisměr */
    const facesOpposite = (seg: DeckSeg, side: 1 | -1): boolean => {
      if (seg.id !== SHARED_MEDIAN.id) return false;
      const { ux, uz } = deckFrame(seg.ax, seg.az, seg.bx, seg.bz);
      const x = (seg.ax + seg.bx) / 2, z = (seg.az + seg.bz) / 2;
      const away = (o: number) => Math.min(...opposite.map((line) => line.project(x + uz * o, z - ux * o).d));
      return away(side * SHARED_MEDIAN.offset) < away(-side * SHARED_MEDIAN.offset);
    };
    const mergedInto = world.bridges.find((r) => r.id === MERGED_LINK.into);
    const mergedAxis = mergedInto && new Polyline(Array.from(mergedInto.p));
    /** čára sjezdu, která by ležela na hlavní vozovce, kde už jsou její vlastní */
    const onMain = (s: DeckSeg, offset: number, at: number): boolean => {
      if (s.id !== MERGED_LINK.id || !mergedAxis) return false;
      const { ux, uz } = deckFrame(s.ax, s.az, s.bx, s.bz);
      return mergedAxis.project(s.ax + (s.bx - s.ax) * at + uz * offset, s.az + (s.bz - s.az) * at - ux * offset).d < MERGED_LINK.half;
    };
    // Zábradlí sjezdu nestojí tam, kde sjezd ještě běží po vozovce hlavní desky.
    const edgeRuns = (seg: DeckSeg, side: 1 | -1): [number, number][] => {
      if (facesOpposite(seg, side)) return [[0, 1]];
      const runs = isMalovankaDeck(items[seg.way ?? -1]?.id ?? 0)
        ? dropEdge(seg, side, near, (x, z) => terrain.heightAt(x, z), plateAt) : railEdge(seg, side);
      const length = Math.hypot(seg.bx - seg.ax, seg.bz - seg.az);
      if (seg.id !== MERGED_LINK.id || !length) return runs;
      return runs.flatMap(([from, to]) => offMain(from * length, to * length,
        (at) => onMain(seg, (seg.hw - 0.25) * side, at / length)).map(([a, b]): [number, number] => [a / length, b / length]));
    };
    /** zábradlí lávek, ramp a schodů; kolizi dostane po postavení všech desek (walkRailGuards.ts) */
    const walkRails: WalkRail[] = [];
    /** nakreslené kusy zábran u vrcholů os, pro uzavření klínů v lomech (kinkGuards.ts) */
    const kinkPieces: KinkPiece[] = [];
    for (const { seg, stone } of edges) for (const side of [1, -1] as const) for (const [t0, t1] of edgeRuns(seg, side)) {
      const median = facesOpposite(seg, side);
      const s = subSeg(seg, t0, t1), off = (median ? SHARED_MEDIAN.offset : seg.hw - 0.25) * side;
      const roadId = seg.way === undefined ? undefined : items[seg.way]?.id;
      const roadName = seg.way === undefined ? undefined : items[seg.way]?.name;
      const landings = stairLandings.get(seg.id ?? 0) ?? [];
      // Běžný přesah stěny vykrývá spáry mezi díly, ale u schodů by přesáhl do nášlapu.
      const stairEnd = landings.some(landing => (t0 > 0 && Math.hypot(s.ax - landing.ax, s.az - landing.az) < 2.5)
        || (t1 < 1 && Math.hypot(s.bx - landing.ax, s.bz - landing.az) < 2.5));
      const wallOverlap = stairEnd ? 0 : .3;
      // Prvních 5,85 m na 5. května přiléhá k pozemnímu protisměru.
      // Ten v seznamu desek není, takže outerEdge vrací i hranu uvnitř vozovky.
      if (roadId === 1058830967 && side === 1 && seg.ax === items[seg.way!].p[0]) continue;
      // U východního čela přiléhá k desce odbočka a protisměr. Na jižní hraně 913591234 platí výjimka jen pro
      // konec, kde ji odbočka 4844921 přechází: dál na západ je za hranou sráz k 8 m a odbočka vlastní zábranu nemá.
      if ((roadId === 913591234 && side === -1 && t0 > .5) || (roadId === 913591235 && side === 1)) continue;
      if (roadId === 916606235 && !portWaterSide(s, side, (x, z) => terrain.isWater(x, z))) continue;
      // plné tmavé zábradlí by v noci vedle osvětlené vozovky bylo jen černým pruhem
      if (isMalovankaDeck(roadId ?? 0) || isMrazovkaDeck(roadId ?? 0)) {
        const { ux, uz } = deckFrame(s.ax, s.az, s.bx, s.bz);
        fence.push({ ax: s.ax + uz * off, az: s.az - ux * off, ha: s.ha, bx: s.bx + uz * off, bz: s.bz - ux * off, hb: s.hb });
        continue;
      }
      if (roadId === 27792986) {
        const left = joinedParapet(seg, t0, t1, off - .04);
        const right = joinedParapet(seg, t0, t1, off + .04);
        this.parapet(side === 1 ? right : left, 0, 1);
        railGeo.push(joinedWall(left, right));
        walkRails.push({ span: joinedParapet(seg, t0, t1, off), offset: 0, side });
        continue;
      }
      if (roadId === 40706224 && seg.floorAt) {
        const floorAt = seg.floorAt;
        const cuts = [t0];
        for (let k = 1; k < VLTAVSKA_END_STEPS; k++) {
          const t = k / VLTAVSKA_END_STEPS;
          if (t0 < t && t < t1) cuts.push(t);
        }
        cuts.push(t1);
        const point = (t: number) => joinedParapet(seg, t, t, off);
        const height = (x: number, z: number) => (floorAt(x, z) ?? this.deckAt(x, z, undefined, roadId) ?? seg.ha) + BRIDGE_ASPHALT_LIFT;
        for (let k = 1; k < cuts.length; k++) {
          const start = point(cuts[k - 1]), end = point(cuts[k]);
          const edge = { ...s, ax: start.ax, az: start.az, bx: end.bx, bz: end.bz,
            ha: height(start.ax, start.az), hb: height(end.bx, end.bz) };
          this.parapet(edge, side * 0.04, 1);
          addVltavskaParapetSection(railGeo, edge, k === 1 || k + 1 === cuts.length);
          walkRails.push({ span: edge, offset: side * 0.04, side });
        }
        continue;
      }
      if (roadId === 40706225) {
        // U STOP leží vnější hrana na sousední desce. Krátký díl generického
        // parapetu vybíhal opačným směrem než zábrana a končil uprostřed chodníku.
        if (side === -1 && Math.hypot(s.ax - 1117.3, s.az + 1113.2) < 0.1
          && Math.hypot(s.bx - 1119, s.bz + 1112.1) < 0.1) continue;
        hlavkuvEdges.push({ seg, from: t0, to: t1, offset: off, side });
        continue;
      }
      // Nájezd silničního mostu už leží na zemi: zábradlí ani úchop tam nejsou, jen by přehradily sousední vozovku.
      if (ROAD_DECK_IDS.includes(roadId ?? 0)) {
        // Pod Krejcárkem se parapet řídí pádem po kratších dílech (highDecks níže).
        if (roadId !== 25925537) {
          const { ux, uz } = deckFrame(s.ax, s.az, s.bx, s.bz);
          if ([[s.ax, s.az, s.ha], [s.bx, s.bz, s.hb]].every(([x, z, h]) => terrain.heightAt(x + uz * off, z - ux * off) >= h - .3)) continue;
        }
      }
      const nusle = isNusleRail(roadName, roadId), highway = isHighwayRail(roadName);
      // V lomu se kreslená zídka a svodidlo řežou na pokos, jinak na vnější straně zůstane průhledný klín.
      // Kolize plné zídky se nemění (klín v ní zavírá kinkGuards.ts a výjimky v datech jsou klíčované rovnými díly).
      const kink = mitred.has(roadId) && bentAt(seg);
      // Co je z této hrany opravdu nakreslené (pro kolizi lávek): jinde než na přímé čáře ho přepíše jeho větev.
      let shown = { span: s, offset: off };
      // Otevřené ústí na zemi: kresba, úchop i kolize začínají až za ním.
      const from = Math.max(t0, highDecks.has(roadId ?? 0) ? highDeckMouth(roadId!, seg.ax, seg.az, seg.bx, seg.bz) : 0);
      if (from >= t1) continue;
      // Pod Krejcárkem se parapet ořezává: úchop se tam přidá až s ním, ať nevede ve vzduchu.
      if (roadId !== 25925537) this.parapet(from > t0 ? subSeg(seg, from, t1) : s,
        off + side * (stone && !highway ? 0.25 : 0.04), nusle ? 2.7 : stone && !highway ? 1.1 : 1);
      if (nusle) {
        addNusleFence(railGeo, s, off);
        const { ux, uz } = deckFrame(s.ax, s.az, s.bx, s.bz);
        this.deckGuards.push({
          ax: s.ax + uz * off, az: s.az - ux * off, bx: s.bx + uz * off, bz: s.bz - ux * off,
          base: s.ha, endBase: s.hb, top: s.ha + NUSLE_TOP, topB: s.hb + NUSLE_TOP, id: -1, deckGuard: true,
        });
      } else if (highway) {
        const [line, o] = kink ? [mitredSpan(seg, t0, t1, off, 0), 0] : [s, off];
        // Kde se svodidlo pod horní desku 26226911 nevejde, zůstane jen kolize (neprošel by tam ani člověk, ani auto);
        // dostane ji celý okraj, od srázu 1 m, takže navazuje na nakreslenou část a končí s volným prostorem.
        const underDeckEdge = side === 1 && UNDER_DECK_EDGES.has(roadId);
        if (underDeckEdge) walkRails.push({ span: line, offset: o, side });
        addHighwayGuard(railGeo, line, o, median ? undefined : (x, z, base) => {
          // Barrandovský most: pod horní deskou se svodidlo kreslí všude, kde se vejde.
          const other = this.deckAt(x, z, underDeckEdge ? base + UNDER_DECK_RAIL : undefined);
          return other !== null && other > base + 0.05 && other > (s.ha + s.hb) / 2 + 0.08;
        // Zvednuté mosty v ulici 5. května: pod nakresleným svodidlem je 6 m, musí zastavit (jen kde je nakreslené).
        }, ROAD_DECK_IDS.includes(roadId!) || highDecks.has(roadId!) ? (piece) => {
          const { ux, uz } = deckFrame(piece.ax, piece.az, piece.bx, piece.bz);
          this.deckGuards.push({ ax: piece.ax + uz * o, az: piece.az - ux * o, bx: piece.bx + uz * o, bz: piece.bz - ux * o,
            base: piece.ha, endBase: piece.hb, top: piece.ha + 1, topB: piece.hb + 1, deckGuard: true, id: -1 });
        } : MICHELSKA_EAST.has(roadId) ? (piece) => { this.deckGuards.push(...dropGuards(piece, o, side, terrain)); }
          // Dálniční mosty s nejvyššími pády: kolize jen z nakreslených dílů a od srázu 1 m jako u zábradlí
          // lávek; díly nedrží toho, kdo jde po zemi pod okrajem desky (noGrip).
          : GUARDED_HIGHWAYS.has(roadName!) && !underDeckEdge ? (piece) => { walkRails.push({ span: piece, offset: o, side }); } : undefined);
      } else if (roadId !== undefined && VLTAVSKA_SWITCHBACK.has(roadId)) {
        addVltavskaRampRail(railGeo, seg, t0, t1, off);
        shown = { span: joinedParapet(seg, t0, t1, off), offset: 0 };
      } else if (roadId === 40706224) {
        addVltavskaRoadParapet(railGeo, seg, t0, t1, off);
      } else if (roadId === 916606235) {
        addOpenBridgeRail(railGeo, s, off);
      } else if (highDeckClipped(roadId ?? 0)) {
        // Pásy jednoho mostu: parapet jen na vnější straně krajních stezek. Větev musí být před kamennými mosty.
        const { ux, uz } = deckFrame(s.ax, s.az, s.bx, s.bz);
        if (!lineParapet(roadId!, (s.az + s.bz) / 2, -ux * off)) continue;
        stoneGeo.push(tinted(sideWall(s, off, 1.0, 0.08, 0, wallOverlap), new THREE.Color(highDeckParapet(roadId!))));
        this.deckGuards.push({ ax: s.ax + uz * off, az: s.az - ux * off, bx: s.bx + uz * off, bz: s.bz - ux * off,
          base: s.ha, endBase: s.hb, top: s.ha + 1, topB: s.hb + 1, deckGuard: true, id: -1 });
      } else if (stone && roadId === 34186384) {
        const { ux, uz } = deckFrame(s.ax, s.az, s.bx, s.bz);
        const dx = uz * off, dz = -ux * off;
        stoneGeo.push(gradedSlab({
          ...s, ax: s.ax + dx, az: s.az + dz, bx: s.bx + dx, bz: s.bz + dz,
          ha: s.ha + 1.1, hb: s.hb + 1.1, hw: 0.25,
        }, 1.1));
      } else if (stone && shared[-1 - (seg.way ?? 0)]?.name === LEGII) {
        balusterGeo.push(...legiiParapet(s, off, strip));
        solidParapets.push({ span: s, offset: off, height: LEGII_PARAPET, halfWidth: 0.25 });
      } else if (stone) {
        const wall = roadId === STRAKONICKA_LINK
          ? joinedWall(joinedParapet(seg, t0, t1, off - .25), joinedParapet(seg, t0, t1, off + .25), .25, 1.1)
          : kink ? joinedWall(mitredSpan(seg, t0, t1, off - .25, wallOverlap / 2), mitredSpan(seg, t0, t1, off + .25, wallOverlap / 2), .25, 1.1)
          : sideWall(s, off, 1.1, 0.5, 0, wallOverlap);
        stoneGeo.push(wall);
        solidParapets.push({ span: s, offset: off, height: 1.1, halfWidth: 0.25 });
      } else if (roadId !== undefined && patockovaRail(roadId)) {
        // Vnitřní madla ukončit před překryvem s deskou rampy a jižní podestou.
        // Zkrácení se týká jen kresby, parapet výše zůstává po celé délce.
        const end = roadId === 1316746775 && side === 1 ? 0.65
          : roadId === 1316746767 && side === -1 && s.ha < s.hb ? 0.6 : 1;
        shown = { span: end < 1 ? subSeg(s, 0, end) : s, offset: off };
        addOpenBridgeRail(railGeo, shown.span, off, 1.8, true);
      } else if (roadId !== undefined && OPEN_BRIDGE_RAILS.has(roadId)) {
        addOpenBridgeRail(railGeo, s, off, vytonWalks.has(roadId) && !items[seg.way!].steps ? 5 : 1.8);
      } else if (highDecks.has(roadId ?? 0)) {
        // Most ve skutečné výšce: parapet z kamene opěr (černá plocha by zabrala půl pohledu) a pevný
        // po celé délce. Pravidlo srázu by ho u schodů vynechalo, protože schody bere jako oporu.
        const edge = joinedParapet(seg, from, t1, off), color = highDeckParapet(roadId!);
        const add = (part: typeof edge, ha: number, hb: number) => {
          const wall = sideWall(part, 0, 1.0, 0.08, 0, .04);
          stoneGeo.push(color ? tinted(wall, new THREE.Color(color)) : wall);
          this.deckGuards.push({ ax: part.ax, az: part.az, bx: part.bx, bz: part.bz,
            base: ha, endBase: hb, top: ha + 1, topB: hb + 1, deckGuard: true, id: -1 });
        };
        if (roadId !== 25925537) { add(edge, edge.ha, edge.hb); continue; }
        // Pod Krejcárkem jen tam, kde je metr za hranou nájezdu pád přes 30 cm.
        const { ux, uz } = deckFrame(s.ax, s.az, s.bx, s.bz);
        const lerp = (p: number, q: number, t: number) => p + (q - p) * t, out = off + side * 1.25;
        const n = Math.max(1, Math.ceil(Math.hypot(s.bx - s.ax, s.bz - s.az) / .5));
        const drop = (t: number) => lerp(s.ha, s.hb, t)
          - terrain.heightAt(lerp(s.ax, s.bx, t) + uz * out, lerp(s.az, s.bz, t) - ux * out) > .3;
        for (let k = 0, from = -1; k <= n; k++) {
          const open = k < n && drop((k + .5) / n);
          if (open && from < 0) from = k;
          if (open || from < 0) continue;
          const part = subSeg(edge, from / n, k / n), ha = lerp(s.ha, s.hb, from / n), hb = lerp(s.ha, s.hb, k / n);
          this.parapet({ ...part, ha, hb }, side * (stone ? 0.25 : 0.04), stone ? 1.1 : 1);
          add(part, ha, hb);
          from = -1;
        }
      } else if (CREST_IDS.includes(roadId ?? 0)) {
        // Přerovnaný profil (Povltavská): na nízkých koncích je sráz pod 2 m, parapet ale musí zastavit po celé délce.
        railGeo.push(sideWall(s, off, 1.0, 0.08, 0, wallOverlap));
        const { ux, uz } = deckFrame(s.ax, s.az, s.bx, s.bz);
        this.deckGuards.push({ ax: s.ax + uz * off, az: s.az - ux * off, bx: s.bx + uz * off, bz: s.bz - ux * off,
          base: s.ha, endBase: s.hb, top: s.ha + 1, topB: s.hb + 1, deckGuard: true, id: -1 });
      } else {
        const edge = (offset: number) => {
          const face = kink ? mitredSpan(seg, t0, t1, offset, wallOverlap / 2) : joinedParapet(seg, t0, t1, offset);
          // Na začátku sjezdu zachovej přesah k původní spojce parapetů.
          if (roadId === KARTOUZSKA_LINK && side === -1 && s.az > 1723 && s.bz < 1723) {
            const { ux, uz } = deckFrame(seg.ax, seg.az, seg.bx, seg.bz);
            face.ax -= ux * .15;
            face.az -= uz * .15;
          }
          return face;
        };
        const jointed = roadId === MODRANSKA_LINK || JOINTED_LINKS.has(roadId);
        if (jointed) shown = { span: edge(off), offset: 0 };
        const wall = jointed || kink
          ? joinedWall(edge(off - .04), edge(off + .04))
          : sideWall(s, off, 1.0, 0.08, 0, wallOverlap);
        // Plná zídka je z betonu; černá barva železa z ní dělala plát uprostřed ramp a náměstí. Tyčové zábradlí by
        // na ~39 km úseků přidalo tisíce trojúhelníků v záběru. Na chráněných mostech se nic nemění.
        if (/Hlávkův|Jiráskův/.test(roadName ?? '')) railGeo.push(wall);
        else stoneGeo.push(tinted(wall, new THREE.Color(PARAPET_CONCRETE)));
        solidParapets.push({ span: s, offset: off, height: 1, halfWidth: 0.04 });
        // Sjezd na Kartouzskou: pravidlo srázu drží auta až od 2 m, zábradlí je ale nakreslené už od paty.
        if (roadId === KARTOUZSKA_LINK) this.deckGuards.push(...dropGuards(s, off, side, terrain));
        // Odbočka 4844921 u 5. května: totéž, zídka stojí i nad svahem nižším než 2 m.
        if (roadId === 4844921) this.deckGuards.push(...dropGuards(s, off, side, terrain));
      }
      const item = seg.way === undefined ? undefined : items[seg.way];
      // Jiráskův most má vlastní kresbu a volné dráhy u konců, klín by je přehradil.
      if (item && roadId !== undefined && (t0 === 0 || t1 === 1) && !/Jiráskův/.test(item.name ?? '')) kinkPieces.push({ way: jointWay(roadId), side, span: s, offset: off, atStart: t0 === 0, atEnd: t1 === 1 });
      // Svodidlo a plot na Nuselském mostě mají vlastní pravidla; svodidlo se místy nekreslí a řeší se výš po dílech.
      // Chráněné mosty beze změny. Chodník Hlávkova mostu (34186384) má jen kolizi podél nakreslené zídky, nic nového se nekreslí.
      if (item && !item.rail && !highway && !nusle && (GUARDED_ROAD_RAILS.has(roadId) || roadId === 34186384
        || (item.road === undefined && !/Karlův|Hlávkův|Jiráskův/.test(item.name ?? '')))) walkRails.push({ ...shown, side });
    }
    if (items.some((item) => item.id === BARRANDOV_GORE.way)) {
      const { height, rail, parapet } = BARRANDOV_GORE, [, [ax, az], [bx, bz]] = rail;
      addHighwayGuard(railGeo, { ax, az, bx, bz, ha: height, hb: height, hw: 0 }, 0);
      for (const line of [[rail[0], rail[2]], parapet]) for (let k = 1; k < line.length; k++) {
        this.deckGuards.push({ ax: line[k - 1][0], az: line[k - 1][1], bx: line[k][0], bz: line[k][1],
          base: height, endBase: height, top: height + 1, topB: height + 1, deckGuard: true, id: -1 });
      }
    }
    const guards: { seg: DeckSeg; off: number; minRun: number }[] = [];
    for (const seg of guardedRail) for (const side of [1, -1] as const) {
      const off = side * (seg.hw + RAIL_RAIL_OUT), { drop, minRun } = railDeckTrim(items[seg.way!].id);
      for (const [t0, t1] of railDeckRuns(seg, side, guardedRail, (x, z) => terrain.heightAt(x, z), drop))
        guards.push({ seg: subSeg(seg, t0, t1), off, minRun });
    }
    const edge = ({ seg, off }: (typeof guards)[number]) => {
      const { ux, uz } = deckFrame(seg.ax, seg.az, seg.bx, seg.bz);
      return { ...seg, ax: seg.ax + uz * off, az: seg.az - ux * off, bx: seg.bx + uz * off, bz: seg.bz - ux * off };
    };
    const kept = new Set(longRailRuns(guards.map((g) => ({ ...edge(g), guard: g })), (l) => l.guard.minRun).map((l) => l.guard));
    for (const g of guards) {
      if (!kept.has(g)) continue;
      addOpenBridgeRail(railGeo, g.seg, g.off, 1.8, true);
      const s = edge(g);
      this.deckGuards.push({ ax: s.ax, az: s.az, bx: s.bx, bz: s.bz,
        base: s.ha, endBase: s.hb, top: s.ha + 1.05, topB: s.hb + 1.05, deckGuard: true, id: -1 });
    }
    const joint = OKRUH_PARAPET_JOINT.map(([x, z, id]) => [x, z, this.deckAt(x, z, undefined, id)] as const);
    if (joint.every(([, , y]) => y !== null)) {
      const [[ax, az, ha], [bx, bz, hb]] = joint as readonly (readonly [number, number, number])[];
      railGeo.push(sideWall({ ax, az, bx, bz, ha, hb, hw: 0 }, 0, 1.0, 0.08, 0, .06));
      this.deckGuards.push({ ax, az, bx, bz, base: ha, endBase: hb, top: ha + 1, topB: hb + 1, deckGuard: true, id: -1 });
    }
    const rampHeight = 1.1, rampHalfWidth = 0.25;
    const ramps = hlavkuvEdges.map(({ seg, from, to, offset, side }) => ({
      axis: joinedParapet(seg, from, to, offset),
      left: joinedParapet(seg, from, to, offset - rampHalfWidth),
      right: joinedParapet(seg, from, to, offset + rampHalfWidth),
      side,
    }));
    for (const { axis, left, right, side } of ramps) {
      // Sousední díly sdílejí oba konce řezu. Čelo je jen na skutečném konci,
      // kde výběr vnější hrany ponechal volné napojení na sousední desku.
      const same = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz) < .001;
      const start = !ramps.some(({ axis: other, side: sign }) => sign === side && same(axis.ax, axis.az, other.bx, other.bz));
      const end = !ramps.some(({ axis: other, side: sign }) => sign === side && same(axis.bx, axis.bz, other.ax, other.az));
      const wall = box(rampHalfWidth * 2, rampHeight, 1);
      const positions = wall.getAttribute('position');
      for (let i = 0; i < positions.count; i++) {
        const edge = positions.getX(i) > 0 ? right : left, last = positions.getZ(i) > 0;
        const y = (last ? edge.hb : edge.ha) + positions.getY(i) + rampHeight / 2;
        positions.setXYZ(i, last ? edge.bx : edge.ax, y, last ? edge.bz : edge.az);
      }
      const indices = Array.from(wall.index!.array);
      wall.setIndex([...indices.slice(0, 24), ...(end ? indices.slice(24, 30) : []), ...(start ? indices.slice(30) : [])]);
      wall.computeVertexNormals();
      stoneGeo.push(wall);
      this.parapet(side > 0 ? right : left, 0, rampHeight);
      const guard = (ax: number, az: number, ha: number, bx: number, bz: number, hb: number) => {
        this.deckGuards.push({ ax, az, bx, bz, base: ha, endBase: hb, top: ha + rampHeight, topB: hb + rampHeight,
          id: 40706225, deckGuard: true });
      };
      for (const edge of [left, right]) guard(edge.ax, edge.az, edge.ha, edge.bx, edge.bz, edge.hb);
      if (start) guard(left.ax, left.az, left.ha, right.ax, right.az, right.ha);
      if (end) guard(left.bx, left.bz, left.hb, right.bx, right.bz, right.hb);
    }
    for (const p of plates) this.addPlate(p, terrain, deckGeo, soffitGeo, asphaltGeo, fence);
    const panels = joinRails(fence).filter((s) => Math.hypot(s.bx - s.ax, s.bz - s.az) > 0.05);
    for (const s of panels) {
      this.parapet({ ...s, hw: 0 }, 0, 1);
      // Nad srázem panel postavu i auto zastaví, stejně jako plný parapet.
      solidParapets.push({ span: { ...s, hw: 0 }, offset: 0, height: 1, halfWidth: 0.05 });
    }
    const west = tramEdges.get(238128781), east = tramEdges.get(407680624)?.reverse();
    if (west && east && west.length === east.length) {
      deckGeo.push(strip(west, east, west.map(() => [0, 1, 0])));
      for (let i = 1; i < west.length; i++) this.addSeg(trojaMedian(west[i - 1], east[i - 1], west[i], east[i]));
    }
    const markings: THREE.BufferGeometry[] = [];
    if (jiraskuv) markings.push(jiraskuv.markings);
    const tracksNear = nearbyTracks(lanes.filter(l => l.tram).map(l => l.seg));
    const stations = new Map<number, number>();
    const hlavkuvAsphalt: DeckSeg[] = [];
    /** Konce kreslených dílů vozovky silničních mostů: na ně navazuje náběh na konci nájezdu. */
    const deckAsphalt: { road: number; x: number; z: number; y: number; hw: number }[] = [];
    const hlavkuvPaint: { seg: DeckSeg; offset: number; width: number; from: number; to: number }[] = [];
    const asphalt = (seg: DeckSeg, profile?: (x: number, z: number) => number, overlap?: number, surface?: THREE.BufferGeometry, end?: RoadEndProfile): void => {
      const road = seg.way === undefined ? 0 : items[seg.way]?.id ?? 0;
      const parts = ROAD_DECK_IDS.includes(road) && !profile && !surface ? Math.ceil(Math.hypot(seg.bx - seg.ax, seg.bz - seg.az) / 2.05) : 1;
      // Po 2 m, aby zdvih sledoval terén i uprostřed dlouhého dílu.
      if (parts > 1) {
        for (let k = 0; k < parts; k++) {
          const part: DeckSeg = subSeg(seg, k / parts, (k + 1) / parts);
          // Vložený řez po 2 m není lom osy.
          if (k > 0) part.joinPrevUx = part.joinPrevUz = undefined;
          if (k < parts - 1) part.joinNextUx = part.joinNextUz = undefined;
          asphalt(part, profile, overlap, surface, k === parts - 1 ? end : undefined);
        }
        return;
      }
      // Zem napříč vozovkou bývá nakloněná: rozhoduje nejvyšší místo v jejích pruzích.
      const length0 = Math.hypot(seg.bx - seg.ax, seg.bz - seg.az) || 1, sx = (seg.bz - seg.az) / length0 * seg.hw * .7, sz = -(seg.bx - seg.ax) / length0 * seg.hw * .7;
      const cover = (x: number, z: number, h: number, dx = sx, dz = sz) =>
        groundCover(road, h - Math.max(...[-1, -.5, 0, .5, 1].map(k => terrain.heightAt(x + dx * k, z + dz * k))));
      // Zem pod společnou příčkou vzorkuj ve stejných bodech z obou sousedních dílů.
      const outer = JOINTED_LINKS.has(road) ? joinedParapet(seg, 0, 1, seg.hw * .7) : null;
      const s = (ROAD_DECK_IDS.includes(road) || JOINTED_LINKS.has(road)) && !profile
        ? { ...seg,
          ha: seg.ha + cover(seg.ax, seg.az, seg.ha, outer ? outer.ax - seg.ax : sx, outer ? outer.az - seg.az : sz),
          hb: seg.hb + cover(seg.bx, seg.bz, seg.hb, outer ? outer.bx - seg.bx : sx, outer ? outer.bz - seg.bz : sz),
        } : seg;
      if (ROAD_DECK_IDS.includes(road)) deckAsphalt.push({ road, x: s.ax, z: s.az, y: s.ha, hw: s.hw }, { road, x: s.bx, z: s.bz, y: s.hb, hw: s.hw });
      // Kde díl asfaltu láme úhlopříčka, musí se v témže místě (m podél dílu) zlomit i čára.
      let creases = (_off: number, _width: number): number[] => [];
      // U silničních mostů v úrovni svažité země by nižší polovinu desky zakryla vozovka ulice a vznikla zubatá hranice.
      if (ROAD_DECK_IDS.includes(road) && !profile) {
        const ux = (s.bx - s.ax) / length0, uz = (s.bz - s.az) / length0;
        // Asfalt má výšku jen v rozích dílu; čáry ji musejí brát stejně mezi rohy, jinak je uprostřed zakryje.
        // Rohy jsou tam, kde je má pás, tedy i s přesahem za konce dílu.
        const e = overlap ?? .15, corner = (along: number, h: number, o: number) =>
          Math.max(h, terrain.heightAt(s.ax + ux * along + uz * o, s.az + uz * along - ux * o) + ABOVE_STREET);
        const al = corner(-e, s.ha, -s.hw), ar = corner(-e, s.ha, s.hw);
        const bl = corner(length0 + e, s.hb, -s.hw), br = corner(length0 + e, s.hb, s.hw);
        // Deska nad ulicí je rovná: v lomu ji stačí seříznout na pokos jako ostatní mosty.
        const level = al === s.ha && ar === s.ha && bl === s.hb && br === s.hb;
        if (!(level && !end && mitred.has(road) && bentAt(s))) profile = (x, z) => {
          const t = Math.max(0, Math.min(1, ((x - s.ax) * ux + (z - s.az) * uz + e) / (length0 + 2 * e)));
          const o = (((x - s.ax) * uz - (z - s.az) * ux) / s.hw + 1) / 2;
          // Stejné dva trojúhelníky, jaké kreslí strip(): úhlopříčka vede z ar do bl.
          return t + o <= 1 ? al + (ar - al) * o + (bl - al) * t : br + (bl - br) * (1 - o) + (ar - br) * (1 - t);
        };
        if (profile) creases = (off, width) => [off - width / 2, off + width / 2]
          .map((edge) => (1 - (edge / s.hw + 1) / 2) * (length0 + 2 * e) - e);
      }
      if (surface) asphaltGeo.push(surface);
      else if (JOINTED_LINKS.has(road)) asphaltGeo.push(joinedTopStrip(s, 0, 1, 0, s.hw * 2, BRIDGE_ASPHALT_LIFT));
      else if (mitred.has(road) && bentAt(s) && !profile && !end) asphaltGeo.push(joinedTopStrip(s, 0, 1, 0, s.hw * 2, BRIDGE_ASPHALT_LIFT, overlap ?? .15), ...asphaltLips(s, BRIDGE_ASPHALT_LIFT));
      else if (s.id !== 1112129284 && s.id !== 172909891) asphaltGeo.push(topStrip(s, 0, s.hw * 2, BRIDGE_ASPHALT_LIFT, profile, overlap, end));
      if (s.hw < 3 || s.way === undefined) return;
      const length = Math.hypot(s.bx - s.ax, s.bz - s.az), start = stations.get(s.way) ?? 0;
      stations.set(s.way, start + length);
      const count = bridgeLanes.get(items[s.way]?.id) ?? 2;
      if (items[s.way]?.id === 173751818) {
        const distance = Math.hypot(s.bx - 1025.3, s.bz + 2902.9);
        const t = 1 - (trojaStopDistance - distance) / length;
        if (t >= 0 && t < 1) markings.push(topStrip(subSeg(s, t - 0.25 / length, t + 0.25 / length), 0, 2 * s.hw - 0.3, 0.07, profile, 0));
      }
      bridgeMarkings(s.hw, count, start, length, tramBands(s, tracksNear(s)), (off, width, a, b) => {
        if (s.id === 40706225) {
          hlavkuvPaint.push({ seg: s, offset: off, width, from: a / length, to: b / length });
        } else for (const [from, to] of s.id === MERGED_LINK.id ? offMain(a, b, (d) => onMain(s, off, d / length)) : [[a, b]]) {
          if (JOINTED_LINKS.has(road) || (mitred.has(road) && bentAt(s) && !profile)) {
            markings.push(joinedTopStrip(s, from / length, to / length, off, width, 0.058, JOINTED_LINKS.has(road) ? undefined : 0));
            continue;
          }
          const cuts = [from, ...creases(off, width).filter((d) => d > from && d < to).sort((p, q) => p - q), to];
          for (let i = 1; i < cuts.length; i++) markings.push(topStrip(subSeg(s, cuts[i - 1] / length, cuts[i] / length), off, width, 0.058, profile, 0));
        }
      });
    };
    // vozovka a tramvajové koleje na nejvyšší z desek, které se v místě překrývají
    for (const { seg, tram, profile, overlap, trojaEnd, surface, end } of lanes) {
      // Na Legiích používá asfalt i každá hrana kolejnice tutéž výšku mostovky
      // včetně krátkých přesahů spojů. Vzorkování deckAt směšovalo výšky různých
      // překrývajících se desek a lokálně zvedlo asfalt nad kolejnice.
      if (profile) {
        if (tram) for (const o of [HALF_GAUGE, -HALF_GAUGE]) trackGeo.push(railStrip(topStrip(seg, o, 0.08, 0.07, profile, overlap), o));
        else asphalt(seg, profile, overlap, surface);
        continue;
      }
      const len = Math.hypot(seg.bx - seg.ax, seg.bz - seg.az) || 1, n = Math.ceil(len / 2);
      const nx = ((seg.bz - seg.az) / len) * seg.hw * 0.9, nz = (-(seg.bx - seg.ax) / len) * seg.hw * 0.9;
      // po 2 m: souběžné desky mají vrcholy (zlom nájezdu) jinde a uprostřed úseku se výškou liší; u krajů jen drobné
      // rozdíly. Kroky se stejným sklonem se spojí do jednoho pásu.
      const top = (t: number) => {
        const q = subSeg(seg, t, t), x = q.ax, z = q.az;
        const edge = JOINTED_LINKS.has(seg.id) ? joinedParapet(seg, t, t, seg.hw * .9) : null;
        const dx = edge ? (t === 1 ? edge.bx : edge.ax) - x : nx;
        const dz = edge ? (t === 1 ? edge.bz : edge.az) - z : nz;
        let h = q.ha;
        for (const [k, tol] of [[0, 0.6], [1, 0.1], [-1, 0.1]]) {
          const d = this.deckAt(x + dx * k, z + dz * k);
          if (d !== null && d > h && d - q.ha < tol) h = d;
        }
        return h;
      };
      const hs = Array.from({ length: n + 1 }, (_, k) => top(k / n));
      if (trojaEnd !== undefined) {
        const approach = trojaApproach(seg, trojaEnd, hs[trojaEnd ? 0 : n], (x, z) => terrain.heightAt(x, z));
        const { rows, bounds } = approach;
        this.addSeg(bounds);
        const bands = this.roadBands.get('2,-6') ?? [];
        bands.push({ quad: bounds.az < -2750 ? 0 : 2, geo: trojaAsphalt(approach) });
        this.roadBands.set('2,-6', bands);
        for (const i of [0, 2]) {
          const side = rows[i], bottom = side.map(([x, y, z]) => [x, Math.min(terrain.heightAt(x, z), y) - 0.2, z]);
          const sign = (i - 1) * (trojaEnd ? 1 : -1) / (0.9 * seg.hw);
          deckGeo.push(strip(side, bottom, side.map(() => [sign * nx, 0, sign * nz])));
        }
      }
      for (let k = 0; k < n;) {
        let e = k + 1;
        while (e < n && Math.abs(hs[e + 1] - hs[e] - (hs[k + 1] - hs[k])) < 0.002) e++;
        const s: DeckSeg = { ...subSeg(seg, k / n, e / n), ha: hs[k], hb: hs[e] };
        if (tram) for (const o of [HALF_GAUGE, -HALF_GAUGE]) trackGeo.push(railStrip(topStrip(s, o, 0.08, 0.07), o));
        else {
          if (s.id === 40706225) {
            // Vložený řez sklonu uvnitř jedné úsečky není lom v půdorysu.
            if (k > 0) s.joinPrevUx = s.joinPrevUz = undefined;
            if (e < n) s.joinNextUx = s.joinNextUz = undefined;
            hlavkuvAsphalt.push(s);
          }
          if (JOINTED_LINKS.has(s.id) || mitred.has(s.id)) {
            // Vložený podélný vzorek není vrchol osy a nepotřebuje řez do pokosu.
            if (k > 0) s.joinPrevUx = s.joinPrevUz = undefined;
            if (e < n) s.joinNextUx = s.joinNextUz = undefined;
          }
          asphalt(s, undefined, undefined, undefined, e === n ? end : undefined);
        }
        k = e;
      }
    }
    // Konec nájezdu silničního mostu: vozovka leží o desítku centimetrů výš než ulice pod ní a pod hranou bylo
    // vidět kamenné tělo desky. Krátký náběh ji svede na ulici (jen obraz, auta jedou po zemi).
    for (const [id, high] of highDecks) if (ROAD_DECK_IDS.includes(id) && id !== 25925537) for (const pieces of high.approaches) {
      const end = pieces.at(-1);
      const from = end && deckAsphalt.find((p) => p.road === id && Math.hypot(p.x - end.bx, p.z - end.bz) < .05);
      if (!end || !from) continue;
      const length = Math.hypot(end.bx - end.ax, end.bz - end.az) || 1, ux = (end.bx - end.ax) / length, uz = (end.bz - end.az) / length;
      // Kam zasahuje širší deska vedlejší vozovky (i po zúžení), drží se náběh nad ní, jinak by z něj vyčníval kámen.
      const beside = [...highDecks].filter(([other]) => other !== id && ROAD_DECK_IDS.includes(other))
        .map(([other, deck]) => ({ deck, axis: new Polyline(deck.p), hw: deck.hw + highDeckWiden(other) }));
      const nose = (x: number, z: number) => {
        const t = Math.max(0, Math.min(1, ((x - end.bx) * ux + (z - end.bz) * uz) / 3));
        // Náběh začíná na stejné výšce, na jaké v tomtéž místě příčky končí asfalt desky.
        // Pás desky má výšku jen v rozích, napříč ji proto bereme stejně mezi oběma okraji.
        const side = (o: number) => Math.max(from.y, terrain.heightAt(end.bx + uz * o, end.bz - ux * o) + ABOVE_STREET);
        const left = side(-from.hw), top = left + (side(from.hw) - left) * (((x - end.bx) * uz - (z - end.bz) * ux) / from.hw + 1) / 2;
        const y = top + (terrain.heightAt(x, z) + .02 - top) * t;
        return Math.max(y, ...beside.filter(({ axis, hw }) => axis.project(x, z).d <= hw + .5).map(({ deck }) => deck.heightAt(x, z)));
      };
      // Po metru napříč i po délce, ať sleduje svah i hranu vedlejší desky.
      for (let k = 0; k < 3; k++) for (let off = -from.hw + .5; off < from.hw; off++) asphaltGeo.push(topStrip({ ax: end.bx + ux * k,
        az: end.bz + uz * k, bx: end.bx + ux * (k + 1), bz: end.bz + uz * (k + 1), ha: 0, hb: 0, hw: from.hw }, off, 1, BRIDGE_ASPHALT_LIFT, nose, 0));
    }
    // Jen kolize, proto až po kresbě: asfalt ani opěry se podle nich neřídí.
    for (const [id, high] of highDecks) if (highDeckFlatEnds(id)) {
      const { hw } = high;
      // Konec silniční desky na příčném svahu: na vyšší straně platí terén (jako kreslený asfalt) a za koncem
      // kolize přejde na ulici třímetrovým náběhem, jinak vůz na nižší straně spadne z hrany.
      for (const [end, pieces] of high.approaches.entries()) {
        if (!highDeckFlatEnds(id, end ? 'end' : 'start')) continue;
        const last = pieces.at(-1), k = end ? high.p.length - 2 : 0, j = end ? k - 2 : 2;
        const x0 = last ? last.bx : high.p[k], z0 = last ? last.bz : high.p[k + 1];
        const fx = last ? last.bx - last.ax : high.p[k] - high.p[j], fz = last ? last.bz - last.az : high.p[k + 1] - high.p[j + 1];
        const length = Math.hypot(fx, fz) || 1, ux = fx / length, uz = fz / length;
        // Bez přidaných chodníků za hranou rampy nic nakresleného není: širší náběh by tam zvedal chodce do vzduchu.
        const y0 = last ? last.hb : high.heightAt(x0, z0), half = hw + highDeckWiden(id) + (TESNOV_RAMPS.has(id) ? .3 : 2.3);
        const xs = [x0 + uz * half, x0 - uz * half], zs = [z0 - ux * half, z0 + ux * half];
        const ends = (v: number[], d: number) => [...v.map((p) => p - d * 40), ...v.map((p) => p + d * 3)];
        this.addSeg({ ax: Math.min(...ends(xs, ux)), az: Math.min(...ends(zs, uz)),
          bx: Math.max(...ends(xs, ux)), bz: Math.max(...ends(zs, uz)), hw: 0, ha: 0, hb: 0,
          floorAt: (x, z) => {
            const along = (x - x0) * ux + (z - z0) * uz, across = (x - x0) * uz - (z - z0) * ux;
            if (along <= -40 || along >= 3 || Math.abs(across) > half) return null;
            const ground = terrain.heightAt(x, z);
            // Navazuje se jen na povrch u země: nad 50 cm se zdvih ztrácí a od 70 cm není žádný.
            // Do stran i na zadním konci plynule mizí, ať kolize sama nevytvoří hranu.
            const near = (gap: number) => Math.max(0, Math.min(1, (.7 - gap) / .2));
            const side = Math.min(1, half - Math.abs(across));
            if (along > 0) {
              // Rozhoduje výška v čele desky na stejné příčce, ne jen zem o kus dál.
              const edge = y0 - terrain.heightAt(x - ux * along, z - uz * along);
              const lift = (y0 - ground) * (1 - along / 3) * near(Math.max(edge, y0 - ground)) * side;
              return lift > 0 ? ground + lift : null;
            }
            // Kde terén vyčnívá nad desku, platí terén.
            const gap = high.heightAt(x, z) - ground;
            if (gap <= 0) return ground;
            const lift = gap * near(gap) * side * Math.min(1, (along + 40) / 3);
            return lift > 0 ? ground + lift : null;
          } });
      }
    }
    const hlavkuvSections = hlavkuvAsphalt.map(hlavkuvAsphaltSection);
    if (hlavkuvSlabs.length && hlavkuvSections.length) {
      const shoulders = hlavkuvShoulders.flatMap(i => deckTopFaces(deckGeo[i]));
      const asphaltCovers: DeckSurface[] = [];
      for (const index of hlavkuvSlabs) {
        const slab = deckGeo[index];
        const positions = slab.getAttribute('position'), normals = slab.getAttribute('normal');
        const westSide = Array.from({ length: positions.count }, (_, i) => i)
          .filter(i => normals.getX(i) < -.8)
          .map(i => new THREE.Vector3().fromBufferAttribute(positions, i))
          .sort((a, b) => b.y - a.y).slice(0, 2).sort((a, b) => a.z - b.z);
        const [start, end] = westSide;
        const roof = deckTopFaces(slab)[0];
        if (!start || !end || !roof || end.z - start.z < .1) continue;
        const west = (z: number) => THREE.MathUtils.lerp(start.x, end.x, (z - start.z) / (end.z - start.z));
        const edge = (left: number, right: number): Pair[] =>
          [[start.x + left, start.z], [start.x + right, start.z], [end.x + right, end.z], [end.x + left, end.z]];
        const asphaltJoin = hlavkuvSections.flatMap(({ corners, height }) => {
          const bevel = .30;
          return [[-bevel, 0], [0, 3.2]].flatMap(([left, right]) =>
            hlavkuvSurface(corners, edge(left, right), (x, z) => {
              const t = THREE.MathUtils.clamp((x - west(z) + bevel) / bevel, 0, 1);
              return THREE.MathUtils.lerp(height(x, z) - .003, roof.height(x, z) + .004, t);
            }, true));
        });
        // Ze stejné hrany se odvodí náběh chodníku, pouze v jeho půdorysu.
        const sideStrip = edge(-.45, .05);
        const covers = shoulders.flatMap(({ corners, height }) => {
          const joinHeight = (x: number, z: number) => THREE.MathUtils.lerp(height(x, z),
            roof.height(x, z) + .004, THREE.MathUtils.clamp((x - west(z) + .45) / .45, 0, 1));
          const parts = clipping.difference(clipping.intersection([corners], [sideStrip]), ...hlavkuvSections.map(s => [s.corners]));
          return parts.flatMap(([ring, ...holes]) => {
            const outline = ring.slice(0, -1), inner = holes.map(hole => hole.slice(0, -1));
            const toVectors = (points: Pair[]) => points.map(([x, z]) => new THREE.Vector2(x, z));
            const triangles = THREE.ShapeUtils.triangulateShape(toVectors(outline), inner.map(toVectors));
            const points = [outline, ...inner].flat();
            return triangles.map(ids => ({ corners: ids.map(id => points[id]), height: joinHeight }));
          });
        });
        if (covers.length) {
          deckGeo[index] = trimDeckFaces(slab, covers, 'wall');
          deckGeo.push(...covers.flatMap(({ corners, height }) => hlavkuvSurface(corners, corners, height, true)));
          slab.dispose();
        }
        asphaltGeo.push(...asphaltJoin);
        asphaltCovers.push(...asphaltJoin.flatMap(deckTopFaces));
      }
      for (const index of hlavkuvShoulders) {
        if (!asphaltCovers.length) break;
        const shoulder = deckGeo[index];
        deckGeo[index] = trimDeckFaces(shoulder, asphaltCovers, 'top');
        shoulder.dispose();
      }
    }
    for (const { seg, offset, width, from, to } of hlavkuvPaint) {
      // Společný řez v lomu určuje tvar čáry. Každý překrývající se pás
      // asfaltu dostane právě část čáry na své rovině, i když přebíhá přes zlom.
      const left = joinedParapet(seg, from, to, offset - width / 2);
      const right = joinedParapet(seg, from, to, offset + width / 2);
      const paint: Pair[] = [[left.ax, left.az], [left.bx, left.bz], [right.bx, right.bz], [right.ax, right.az]];
      for (const { corners, height } of hlavkuvSections) {
        markings.push(...hlavkuvSurface(corners, paint, (x, z) => height(x, z) + .008));
      }
    }
    // Otevřené podhledy a vlastní říční profil jen pro dva historické mosty bez dosavadního modelu kleneb.
    // Horní deska ani její `deckAt` se nemění; fyzika používá pouze paty nových pilířů.
    for (const { name, axis } of profiledUnderdecks.filter((entry) => entry.name !== 'Štefánikův most')) {
      addProfiledArches(axis, name, terrain, (x, z) => this.deckAt(x, z),
        historicPieces, this.supportAudit, this.walls, this.navigationWalls);
    }
    if (jiraskuv) {
      for (const support of this.supportAudit) {
        if (support.bridge !== 'Jiráskův most') continue;
        for (const guard of jiraskuv.guards) {
          const dx = guard.bx - guard.ax, dz = guard.bz - guard.az, length = Math.hypot(dx, dz);
          const px = support.x - guard.ax, pz = support.z - guard.az;
          if (length < 0.05 || Math.abs(px * dz - pz * dx) / length > 14) continue;
          const t = (px * dx + pz * dz) / (length * length), half = 1.05 / length;
          const lo = Math.max(0, t - half), hi = Math.min(1, t + half);
          if ((hi - lo) * length < 0.05) continue;
          const block = subSeg(guard, lo, hi);
          jiraskuvRail.push(gradedSlab({ ...block, ha: block.ha + 1.12, hb: block.hb + 1.12, hw: 0.17 }, 1.12));
        }
      }
    }
    if (this.stefanik) addStefanikVaults(terrain, this.stefanik.deckAt,
      pierGeo, historicPieces, this.supportAudit, this.walls, this.navigationWalls);

    // Karlův most: úseky z OSM spojené do jedné osy, pilíře s ledolamy pod sochami (uzly OSM, charlesLayout.ts)
    // i na souši (Kampa, nábřeží) a oblouky mezi nimi
    const chain = chainLines(charlesParts);
    // Osa z OSM končí před dlažbou u mostecké věže: pod čelem klesá břeh a je vidět voda.
    // Dlažba a chůze se proto prodlouží průjezdem věže až na náměstí. Pilíře a oblouky zůstanou na původní ose.
    const pavingAxis = chain ? extendCharlesBanks(chain, terrain) : null;
    if (chain && pavingAxis) fitCharlesApproachNorth(pavingAxis, chain);
    if (chain && pavingAxis) this.addCharlesApproaches(chain, pavingAxis);
    const southWall = chain && pavingAxis ? this.charlesSouthApproachWall(chain, pavingAxis, terrain) : [];
    if (chain && pavingAxis && southWall.length > 1) fitCharlesApproachSouth(pavingAxis, chain, southWall);
    // Kolmá čela překrytých osmimetrových desek prosvítala ve sněhu jako přerušovaná čára.
    // Celá osa má v každém zlomu společný řez, včetně spojů tří cest OSM.
    const charlesNear: THREE.BufferGeometry[] = [], charlesFar: THREE.BufferGeometry[] = [];
    if (pavingAxis?.cross && pavingAxis.body) {
      const [from, to] = pavingAxis.body, last = pavingAxis.heights.length - 1;
      // Tělo mostu zůstane jednoduchý pás. Hustý nájezd je jen nablízku, z dálky stačí osa v šířce mostovky.
      if (from > 0) {
        charlesNear.push(bankRibbon(pavingAxis.p.slice(0, (from + 1) * 2), pavingAxis.cross.slice(0, from + 1), 1.4, undefined, pavingAxis.north?.slice(0, from + 1)));
        charlesFar.push(deckRibbon(pavingAxis.p.slice(0, (from + 1) * 2), pavingAxis.heights.slice(0, from + 1), CHARLES_HW, 1.4));
      }
      // U paty věže dlažba končí u vnitřního líce jižní zdi; tělo mostu tam proto není pás v plné šířce.
      let bodyEnd = to;
      if (pavingAxis.south) {
        for (let i = to; i > from; i--) {
          if (Math.abs(pavingAxis.south[i] + CHARLES_HW) > 0.02 || Math.abs(pavingAxis.south[i - 1] + CHARLES_HW) > 0.02) bodyEnd = i - 1;
          else break;
        }
      }
      charlesPaving.push(deckRibbon(pavingAxis.p.slice(from * 2, (bodyEnd + 1) * 2), pavingAxis.heights.slice(from, bodyEnd + 1), CHARLES_HW, 1.4));
      if (bodyEnd < last) {
        const southClip = southWall.length > 1 ? southWall : undefined;
        // Řez ve zlomu osy musí mít na obou stranách normálu konce deckRibbon.
        const join = bankNormal(pavingAxis.p, bodyEnd, bodyEnd + 1);
        charlesNear.push(bankRibbon(pavingAxis.p.slice(bodyEnd * 2), pavingAxis.cross.slice(bodyEnd), 1.4, southClip, pavingAxis.north?.slice(bodyEnd), pavingAxis.south?.slice(bodyEnd), true, join));
        charlesFar.push(charlesFarRibbon(pavingAxis.p.slice(bodyEnd * 2), pavingAxis.heights.slice(bodyEnd), 1.4, pavingAxis.north?.slice(bodyEnd), pavingAxis.south?.slice(bodyEnd), true, join));
      }
    } else if (pavingAxis) charlesPaving.push(deckRibbon(pavingAxis.p, pavingAxis.heights, CHARLES_HW, 1.4));
    else for (const part of charlesParts) charlesPaving.push(deckRibbon(part.p, part.heights, CHARLES_HW, 1.4));
    if (pavingAxis?.north && pavingAxis.cross) charlesNear.push(bankNorthStrip(pavingAxis, 1.4));
    for (const g of charlesPaving) pavingGeo.push(charlesPart(stoneSides(g, pavingMat.color)));
    for (const g of charlesNear) pavingTreads.push(charlesPart(stoneSides(g, pavingMat.color)));
    const pavingFar = charlesFar.map((g) => charlesPart(stoneSides(g, pavingMat.color)));
    if (chain && pavingAxis) this.addCharlesApproachRails(chain, pavingAxis, terrain, stoneGeo, copingGeo, railGeo, pierGeo, southWall);
    const before = [archGeo.length, ringGeo.length, soffitGeo.length], body: CharlesBody | null = chain && { p: chain.p, heights: chain.heights, hw: CHARLES_HW, water: 0, gap: null, piers: [], arches: [], solids: [] };
    if (chain) {
      const cum = cumLength(chain.p), hw = CHARLES_HW;
      const stations = pierStations(statueFrames([{ pts: chain.p, heights: chain.heights, hw }], CHARLES_STATUES, toLocal), 0);
      const vault = kampaVault(stations, s => lineAt(chain.p, cum, chain.heights, s), hw, terrain);
      if (vault) this.walls.push(...vault.walls);
      const built: number[] = [];
      for (const s of stations) {
        const q = lineAt(chain.p, cum, chain.heights, s);
        // od dna (hladina úseku − 5,2 m) nebo 1 m pod terénem po desku
        const water = terrain.isWater(q.x, q.z);
        const face = s === vault?.west ? vault.first : s === vault?.east ? vault.last : null;
        // Na Kampě posunout jen líc do ulice, protější líc dál nese sousední oblouk.
        const shape = cutwaterShape(hw, water, s === vault?.east ? vault.last.s - s : -PIER_HALF,
          s === vault?.west ? vault.first.s - s : PIER_HALF), from = Math.min(...shape.map((v) => v[0])), to = Math.max(...shape.map((v) => v[0]));
        // pata na souši sahá pod nejnižší místo podél obou líců, u Čertovky i pod hladinu
        let foot = Infinity;
        if (!water) for (const o of [-hw - 0.5, hw + 0.5]) for (let i = 0; i <= 8; i++) { const a = from + (to - from) * i / 8, x = q.x + a * q.ax + o * q.az, z = q.z + a * q.az - o * q.ax; foot = Math.min(foot, (terrain.isWater(x, z) ? terrain.waterLevelAt(x, z) : terrain.heightAt(x, z)) - 0.6); }
        const bot = water ? terrain.heightAt(q.x, q.z) - 0.25 : Math.min(terrain.heightAt(q.x, q.z) - 1, face?.y ?? Infinity, foot);
        if (q.y - 1.2 - bot <= 1) continue;
        // v ohybu osy se rovný pilíř a konec oblouku rozestoupí: škvíru zakryje pás od líce k líci
        for (const side of [1, -1]) for (const [a, dir] of [[from, 1], [to, -1]]) {
          const e = lineAt(chain.p, cum, chain.heights, s + a), n = [-q.az * side, 0, q.ax * side];
          const c = [q.x + a * q.ax + n[0] * hw, q.z + a * q.az + n[2] * hw], d = [e.x - e.az * side * hw, e.z + e.ax * side * hw];
          if (((c[0] - d[0]) * q.ax + (c[1] - d[1]) * q.az) * dir > 0.01) pierGeo.push(charlesPart(tinted(strip([[d[0], bot, d[1]], [c[0], bot, c[1]]], [[d[0], q.y - 1.25, d[1]], [c[0], q.y - 1.25, c[1]]], [n, n]), CHARLES_STONE.wall)));
        }
        for (const g of water ? pierHeads(q.x, q.z, q.ax, q.az, hw, bot, terrain.waterLevelAt(q.x, q.z), q.y) : [prism(shape, q.x, q.z, q.ax, q.az, bot, q.y - 1.2)]) pierGeo.push(charlesPart(g.userData.ownColor ? g : tinted(g, CHARLES_STONE.wall)));
        body!.piers.push({ s, water, bot, from: from + s, to: to + s });
        if (water) {
          body!.water = terrain.waterLevelAt(q.x, q.z);
          for (const g of iceGuard(q.x, q.z, q.ax, q.az, hw, body!.water)) historicPieces.push({ geo: charlesPart(g), color: '#8f7d62', far: false });
          // obrys ledolamu do šířky klád: loď jím nepropluje
          const ice = iceOutline(q.x, q.z, q.ax, q.az, hw);
          ice.forEach(([ax, az], i) => { const [bx, bz] = ice[(i + 1) % 4]; this.walls.push({ ax, az, bx, bz, base: body!.water - 1, top: body!.water + ICE.up }); });
        }
        built.push(s);
        // obrys pilíře (ve vodě s ledolamy) jako stěna kolize: na Kampě se prochází pod oblouky, na řece se proplouvá
        const o = shape.map(([a, b]) => [q.x + a * q.ax + b * q.az, q.z + a * q.az - b * q.ax]);
        for (let k = 0; k < o.length; k++) {
          const [a, b] = [o[k], o[(k + 1) % o.length]];
          // zhlaví sahá jen po okap krytu (sedá na něj kormorán, waterfowl.ts), boky pilíře až pod desku
          this.walls.push({ ax: a[0], az: a[1], bx: b[0], bz: b[1], base: bot, top: water && k % 3 !== 2 ? headTop(body!.water, q.y) + 0.12 : q.y - 1.2 });
        }
      }
      this.charlesArches = charlesArches(chain.p, cum, chain.heights, hw, stations, built, terrain, archGeo, ringGeo, soffitGeo, vault, body!);
      archGeo.slice(before[0]).forEach((g) => tinted(g, CHARLES_STONE.wall));
      [archGeo, ringGeo, soffitGeo].forEach((list, i) => list.slice(before[i]).forEach(charlesPart));
      if (stairGap) { const line = [{ pts: chain.p, heights: chain.heights, hw }], h = nearestOnDeck(line, stairGap.x, stairGap.z), o = nearestOnDeck(line, stairGap.ox, stairGap.oz); if (h && o) body!.gap = { s: h.s, side: o.side, half: CHARLES_GAP }; }
      if (body && pavingAxis) {
        const stairs = nearestOnDeck([{ pts: chain.p, heights: chain.heights, hw }], stairX(stairStart), stairStart);
        if (stairs && Math.abs(stairs.dist - hw) < 1) body.terraceGap = { s: stairs.s, side: stairs.side, half: stairWidth / 2 };
        body.paving = pavingAxis;
        body.approach = pavingAxis.approach;
      }
      this.charlesBody = body;
      this.charlesPiers = stations.length;
    }
    if (charles) {
      this.addStairs(charles.stairs, terrain, stoneGeo);
      this.closeKampaWedge(charles.stairs);
      this.addKampaRails(charles.stairs, railGeo, stoneGeo, kampaRailFar);
      this.addSaskaStair(terrain, stoneGeo, railGeo);
    }
    // Jedna dávka mostů, po oblastech zvlášť přepínáme detaily a ořezáváme podle záběru.
    // Vzdálená geometrie vynechává zábradlí a parapety.
    const bounds: number[] = [];
    const buckets = new Map<string, { full: THREE.BufferGeometry[]; far: THREE.BufferGeometry[]; near: boolean }>();
    const add = (geos: THREE.BufferGeometry[], color: THREE.Color, far: boolean, near = false, farOnly = false) => {
      for (const g of geos) {
        // Vlastní barva dílu je značka vzoru pro shader (BRIDGE_PATTERN), nepřebarvit.
        if (!g.userData.ownColor) {
          const col = new Float32Array(g.attributes.position.count * 3);
          for (let i = 0; i < col.length; i += 3) { col[i] = color.r; col[i + 1] = color.g; col[i + 2] = color.b; }
          // Značka horního líce se vejde do tolerance barvy mostovky (0,004) i po převodu na half.
          if (g.userData.handrailLight) {
            for (let i = 0; i < g.attributes.normal.count; i++) if (g.attributes.normal.getY(i) > 0.7) col[3 * i] += 1 / 512;
          }
          g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        }
        g.deleteAttribute('uv');
        const e = extent(g.attributes.position.array, bounds);
        const size = near ? 60 : Bridges.CELL;
        const k = `${Math.floor((e[0] + e[3]) * 0.5 / size)},${Math.floor((e[2] + e[5]) * 0.5 / size)},${near ? 1 : 0}`;
        const b = buckets.get(k) ?? buckets.set(k, { full: [], far: [], near }).get(k)!;
        if (!farOnly) b.full.push(g);
        if (far) b.far.push(g); // sloučení z dílů jen čte
      }
    };
    add(deckGeo, deckMat.color, true);
    add(deckTreads, deckMat.color, false);
    add(deckFar, deckMat.color, true, false, true);
    add(pierGeo, stoneMat.color, true);
    add(pierFar, stoneMat.color, true, false, true);
    add(pavingGeo, pavingMat.color, true);
    add(pavingTreads, pavingMat.color, false);
    add(pavingFar, pavingMat.color, true, false, true);
    add(copingGeo, copingMat.color, false);
    add(asphaltGeo, asphaltMat.color, true);
    add(markings, new THREE.Color('#cdc7ab'), false);
    add(trackGeo, trackMat.color, false);
    add(archGeo, stoneMat.color, true);
    add(ringGeo, ringMat.color, false);
    add(soffitGeo, soffitMat.color, true);
    add(stoneGeo, stoneMat.color, false);
    add(railGeo, railMat.color, false);
    add(kampaRailFar, railMat.color, true, false, true);
    add(jiraskuvRail, new THREE.Color('#a6a8a8'), false);
    // Přibližný střední jas betonu a průhledů ve vzdálené siluetě.
    add(jiraskuvRailFar, new THREE.Color('#929495'), true, false, true);
    add(funicular.flatMap((f) => f.rails), railMat.color, true);
    add(panels.map(panelRail), new THREE.Color(PANEL_RAIL_COLOR), false);
    add(balusterGeo, railMat.color, false);
    add(kampaRails, new THREE.Color(KAMPA_RAIL), false);
    add(troja.ledges, new THREE.Color(TROJA_CONCRETE), true);
    add(troja.paving, new THREE.Color(TROJA_PAVING), true);
    add(troja.wet, new THREE.Color(TROJA_WET), true);
    add(troja.joints, new THREE.Color(TROJA_WET), false);
    add(troja.frame, new THREE.Color(TROJA_STEEL), true);
    add(troja.detail, new THREE.Color(TROJA_STEEL), false);
    for (const { geo, color, far } of historicPieces) add([geo], new THREE.Color(color), far, !far);
    for (const { geo, color, far, close } of manesPieces) add([geo], new THREE.Color(color), far && !close, close);
    this.weatherMaterial = bridgeMaterial(deckMat.color, pavingMat.color, stoneMat.color, soffitMat.color, asphaltMat.color, railMat.color, this.portalMask, this.charlesBody?.water ?? 0);
    this.batch = new ColorBatch(this.weatherMaterial, { name: 'bridges', instances: buckets.size + 1, vertices: 65536 });
    ultraBridge(this.weatherMaterial, this.batch.mesh, (on) => this.setUltraRails(on));
    // oblasti po řádcích (z, pak x) a nejdřív všechny plné geometrie, pak všechny vzdálené: geometrie sousedních
    // oblastí téže úrovně leží v dávce za sebou a bez WEBGL_multi_draw (Firefox) se nakreslí jedním voláním
    // (core/multiDrawFallback.ts)
    const cell = (k: string) => k.split(',').map(Number);
    const list = [...buckets.entries()].sort(([a], [b]) => cell(a)[1] - cell(b)[1] || cell(a)[0] - cell(b)[0]).map(([, b]) => b);
    const fulls = list.map((b) => mergeGeos(b.full));
    // části mostů, které v Ultra střídá podrobné těleso (showBody)
    const fullIds = fulls.map((g, i) => this.track(this.batch.addGeometry(g), list[i].full));
    const farIds = list.map((b) => (b.far.length ? this.track(this.batch.addGeometry(mergeGeos(b.far)), b.far) : -1));
    for (const [k, fullId] of fullIds.entries()) {
      const sphere = fulls[k].boundingSphere!.clone();
      this.cells.push({ id: this.batch.addInstance(fullId), fullId, farId: farIds[k], levels: [fullId, farIds[k], farIds[k], farIds[k]], level: 0, sphere, near: list[k].near });
    }
    // bez WEBGL_multi_draw: viditelné oblasti jedním kreslením ze složených indexů (core/multiDrawFallback.ts)
    this.batch.mesh.userData.fallbackCompact = true;
    this.group.add(this.batch.mesh);
    this.coarse = this.coarseLevels(list.map((b) => b.far));
    // Výšky mostovek (`floorAt`) jsou uzávěry a sdílejí prostředí konstruktoru: bez vyprázdnění by s nimi v paměti
    // zůstaly i všechny díly mostů, které už jsou zkopírované v dávce. Vzdálené díly drží jen `coarseLevels`.
    for (const parts of [deckGeo, deckTreads, deckFar, pierGeo, pierFar, pavingGeo, pavingTreads, pavingFar, copingGeo, asphaltGeo, markings, trackGeo,
      archGeo, ringGeo, soffitGeo, stoneGeo, railGeo, kampaRailFar, jiraskuvRail, jiraskuvRailFar,
      balusterGeo, kampaRails, charlesPaving, charlesNear,
      charlesFar, historicPieces, manesPieces, fulls, troja.ledges, troja.paving, troja.wet, troja.joints, troja.frame,
      troja.detail]) parts.length = 0;
    for (const f of funicular) { f.rails.length = 0; f.detail.length = 0; }
    for (const b of list) { b.full = []; b.far = []; }
    buckets.clear();
    // Které kusy parapetů mají za lícem sráz, spočítal předem tools/build-solid-parapets.ts.
    for (const guard of solidParapetGuards(solidParapets)) this.deckGuards.push(guard);
    this.walkRails = walkRails;
    this.walkGuards = storedWalkRailGuards(walkRails);
    for (const guard of this.walkGuards) this.deckGuards.push(guard);
    this.kinkGuards = kinkGuards(kinkPieces, this.deckGuards, (x, z, maxY) => Math.max(terrain.heightAt(x, z), this.deckAt(x, z, maxY) ?? -Infinity));
    for (const guard of this.kinkGuards) this.deckGuards.push(guard);
    cutLanes([this.deckGuards, this.walkGuards as Seg[], this.kinkGuards as Seg[]]);
    this.markFreeEnds();
  }

  /** Mostní prvky povrchových ramp nesmějí překrývat otevřenou vozovku v portálovém zářezu. */
  setTunnelPortalCuts(cuts: readonly number[][], height: (x: number, z: number) => number): void {
    const masks = mergePortalMaskCuts(cuts);
    // Přebytečné výřezy vynech: jen by se nad nimi kreslil most, kvůli tomu nesmí spadnout načítání grafu.
    if (masks.length > MAX_PORTAL_CUTS) console.warn(`Výřezů mostů u portálů je ${masks.length}, vejde se ${MAX_PORTAL_CUTS}.`);
    for (let i = 0; i < MAX_PORTAL_CUTS; i++) {
      const cut = masks[i];
      if (!cut) {
        this.portalMask.axes.value[i].set(0, 0, 0, 0);
        this.portalMask.limits.value[i].set(0, 0, 0, 0);
        continue;
      }
      let [ax, az, bx, bz, radius] = cut;
      const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz) || 1;
      const previous = i ? masks[i - 1] : undefined;
      const startsPortal = !previous || Math.hypot(previous[2] - ax, previous[3] - az) > 0.02;
      // Zářez, který začíná před ústím, navazuje na mostovku přesně; o jeho délku je kratší i prostor před ním.
      const lead = cut[10] ?? 0, approach = Math.max(0, PORTAL_BRIDGE_APPROACH - lead);
      const roadDeckStart = startsPortal ? approach - (lead ? 0 : PORTAL_BRIDGE_DECK_OVERLAP) : 0;
      if (startsPortal) {
        ax -= (dx / length) * approach;
        az -= (dz / length) * approach;
      }
      const y0 = height(ax, az), y1 = height(bx, bz);
      this.portalMask.axes.value[i].set(ax, az, bx, bz);
      this.portalMask.limits.value[i].set(radius, Math.min(y0, y1) - PORTAL_BRIDGE_BELOW_GROUND, Math.max(y0, y1) + 2.6, roadDeckStart);
    }
    this.portalMask.count.value = masks.length;
  }

  /** Výřezy se ve shaderu všech mostů počítají jen v dohledu ústí (stejně jako u terénu a silnic). */
  setPortalView(on: boolean): void {
    const mat = this.weatherMaterial as THREE.MeshStandardMaterial & { defines: Record<string, string> };
    on &&= this.portalMask.count.value > 0;
    if (('TUNNEL_CUT' in mat.defines) === on) return;
    if (on) mat.defines.TUNNEL_CUT = ''; else delete mat.defines.TUNNEL_CUT;
    mat.needsUpdate = true;
  }

  // Při 500 m držel bližší most v plném detailu i vzdálené mosty ve stejné oblasti.
  static readonly CELL = 250;
  /** vzdálenost (vodorovně od okraje oblasti), od které se kreslí vzdálená geometrie */
  static readonly FAR_LOD = LOD_DIST.bridges[0];
  private batch: ColorBatch;
  private cells: { id: number; fullId: number; farId: number; levels: number[]; level: number; sphere: THREE.Sphere; near: boolean }[] = [];

  /** osa, oblouky a pilíře Karlova mostu pro podrobné těleso v Ultra (ultra/landmarks/bridge.ts) */
  charlesBody: CharlesBody | null = null;
  /** osa, klenby a pilíře Palackého mostu pro podrobné těleso v Ultra (ultra/landmarks/palackeho.ts) */
  palackehoBody: PalackehoBody | null = null;
  /** osa, oblouky a pilíře Čechova mostu pro ocelovou konstrukci v Ultra (ultra/landmarks/cech.ts) */
  cechBody: CechBody | null = null;
  /** osa, klenby a pilíře mostu Legií pro podrobné těleso v Ultra (ultra/landmarks/legii.ts) */
  legiiBody: LegiiBody | null = null;
  /** kolejnice v dávce a jejich polohy mimo Ultra, dokud jsou rozšířené (ultra/railUltra.ts) */
  private readonly railRanges: RailRange[] = [];
  private railSaved: Float32Array[] | null = null;
  private readonly bodyRanges: { body: BridgeBody; id: number; from: number; count: number; saved: Float32Array | null }[] = [];
  private readonly hiddenBodies = new Set<BridgeBody>();
  /** zapamatuje si v geometrii `id` rozsahy vrcholů, které patří tělesům střídaným v Ultra */
  private track(id: number, geos: THREE.BufferGeometry[]): number {
    let from = 0;
    for (const g of geos) {
      const count = g.attributes.position.count, body = g.userData.body as BridgeBody | undefined;
      const rail = g.userData.rail as RailTag | undefined;
      if (rail) this.railRanges.push({ ...rail, id, from });
      if (body) {
        const l = this.bodyRanges[this.bodyRanges.length - 1];
        if (l && l.body === body && l.id === id && l.from + l.count === from) l.count += count;
        else this.bodyRanges.push({ body, id, from, count, saved: null });
      }
      from += count;
    }
    return id;
  }
  /** skryje nebo vrátí těleso mostu v dávce (vrcholy do jednoho bodu, bez dalšího kreslení) */
  setUltraRails(on: boolean): void {
    if (on === !!this.railSaved) return;
    if (on) this.railSaved = widenRails(this.batch.mesh, this.railRanges);
    else { restoreRails(this.batch.mesh, this.railRanges, this.railSaved!); this.railSaved = null; }
  }

  showBody(body: BridgeBody, shown: boolean): void {
    if (shown) this.hiddenBodies.delete(body); else this.hiddenBodies.add(body);
    for (const r of this.bodyRanges) if (r.body === body) this.showRange(r, shown);
  }
  private showRange(r: (typeof this.bodyRanges)[number], shown: boolean): void {
    if (shown === !r.saved) return;
    const g = this.batch.mesh.geometry.attributes.position as THREE.BufferAttribute, a = g.array as Float32Array;
    const at = (this.batch.mesh.getGeometryRangeAt(r.id)!.vertexStart + r.from) * 3, n = r.count * 3;
    if (shown) { a.set(r.saved!, at); r.saved = null; } else { r.saved = a.slice(at, at + n); for (let i = 3; i < n; i++) a[at + i] = a[at + i % 3]; }
    g.addUpdateRange(at, n);
    g.needsUpdate = true;
  }

  /** rozpracovaná stavba hrubých úrovní, null = hotovo */
  private coarse: Generator<void, void> | null = null;
  /**
   * Po dostavění hrubých úrovní nechat normály a indexy dávky jen na kartě. Do dávky pak nejde nic přidat ani přepsat
   * model celý; `showBody` a kolejnice v Ultra přepisují jen polohy a barvy. Bez `WEBGL_multi_draw` nezapínat:
   * náhrada čte indexy a kolo mlýna na Kampě tam přepisuje svou geometrii (world/Landmarks.ts `bakePart`).
   */
  dropCopies = false;
  /**
   * Hrubé úrovně pro velkou vzdálenost po krocích do `budgetMs` (aspoň jeden krok). Do té doby se z dálky kreslí
   * vzdálená geometrie, takže načítání na ně nečeká. Vrací true, když jsou hotové.
   */
  buildCoarse(budgetMs: number): boolean {
    const end = performance.now() + budgetMs;
    while (this.coarse) {
      if (this.coarse.next().done) this.coarse = null;
      if (performance.now() >= end) break;
    }
    return !this.coarse;
  }
  private coarseReserved = false;

  /**
   * Místo pro hrubší úrovně (`coarseLevels`) ještě před zmenšením dávky po načtení: bez něj se dávka při nich zvětší
   * a nahraje na kartu celá podruhé. Hrubé úrovně mají asi 42 % vrcholů a 58 % indexů vzdálených dílů.
   */
  reserveCoarse(): void {
    // `Game.preload` se na téže hře opakuje (neplatný odkaz, nová hra): rezerva se do dávky přičítá jen jednou
    if (!this.coarse || this.coarseReserved) return;
    this.coarseReserved = true;
    let vertices = 0, indices = 0;
    for (const { farId } of this.cells) {
      if (farId < 0) continue;
      const range = this.batch.mesh.getGeometryRangeAt(farId)!;
      vertices += range.vertexCount; indices += range.indexCount;
    }
    this.batch.reserve(Math.ceil(vertices * COARSE_VERTICES), Math.ceil(indices * COARSE_INDICES));
  }

  /** Dvě hrubší úrovně pro panorama z výšky, těleso pro Ultra zvlášť, aby se dalo skrýt. Krok = jedna oblast. */
  private *coarseLevels(far: THREE.BufferGeometry[][]): Generator<void, void> {
    const parts: THREE.BufferGeometry[][] = [], sphere = new THREE.Sphere();
    const alike = (from: THREE.BufferGeometry, to: THREE.BufferGeometry) => { to.userData.body = from.userData.body; to.userData.thin = from.userData.thin; return to; };
    for (const [level, cell, rise] of [[2, 10, 3], [3, 25, 5]] as const) {
      let ready: { k: number; seen: THREE.BufferGeometry[]; merged: THREE.BufferGeometry }[] = [];
      for (let k = 0; k < far.length; k++) {
        // Díly pod šířku pixelu (`thin`) do nejhrubší úrovně nepatří.
        const from = level === 3 ? parts[k].filter((g) => !g.userData.thin) : [...new Set(far[k].map((g) => g.userData.body as BridgeBody | undefined))].flatMap((body) =>
          [false, true].flatMap((thin) => {
            const group = far[k].filter((f) => f.userData.body === body && !!f.userData.thin === thin);
            if (!group.length) return [];
            const g = mergeGeos(group); g.userData.body = body; g.userData.thin = thin; return [g];
          }));
        far[k] = [];
        parts[k] = from.map((g) => alike(g, coarseGeometry(g, cell, rise))).filter((g) => g.index!.count);
        // Podhledy až nakonec: podle nich se při zjednodušení pozná dolní hrana mostovky.
        const seen = parts[k].map((g) => alike(g, withoutUndersides(g))).filter((g) => g.index!.count);
        if (seen.length) ready.push({ k, seen, merged: mergeGeos(seen) });
        // Do dávky po skupinách: Firefox po každé změně indexů skládá své kreslení znovu.
        if (ready.length === COARSE_GROUP || (k === far.length - 1 && ready.length)) {
          yield;
          for (const r of ready) {
            const ranges = this.bodyRanges.length, id = this.track(this.batch.addGeometry(r.merged), r.seen);
            // koule pro výběr v záběru ještě z celého tvaru, skryté těleso ji nesmí zmenšit
            this.batch.mesh.getBoundingSphereAt(id, sphere);
            for (const b of this.bodyRanges.slice(ranges)) if (this.hiddenBodies.has(b.body)) this.showRange(b, false);
            // Drobný most, který by po zjednodušení zmizel, zůstane v jemnější úrovni.
            for (let i: number = level; i < 4; i++) this.cells[r.k].levels[i] = id;
          }
          ready = [];
        }
        yield;
      }
    }
    if (!this.dropCopies) return;
    // obaly modelů musí být známé, než zmizí indexy; po pár v kroku, ať snímek nezdrží
    const { mesh } = this.batch, count = (mesh as unknown as { _geometryInfo: unknown[] })._geometryInfo.length;
    for (let id = 0; id < count; id++) { sphereOf(mesh, id); if (id % 8 === 7) yield; }
    releaseUploadedAttribute(mesh.geometry.attributes.normal as THREE.BufferAttribute, 'bridges.normal');
    releaseUploadedAttribute(mesh.geometry.index!, 'bridges.index');
  }

  /** Existing bridge draw batch reused by batched sculptural accessories in Landmarks. */
  get landmarkBatch(): ColorBatch { return this.batch; }

  /** mosty kreslit jen do dohledu (výš nad městem dál), z dálky bez zábradlí */
  /** frac = podíl dohledu z výšky podle kvality (viz viewFraction v Game), scale = měřítko prahů podle dohledu (lodScale) */
  updateVisibility(cam: THREE.Vector3, frac = 1, scale = 1): void {
    const max = cam.y > 120 ? 6000 * frac : 2500;
    for (const c of this.cells) {
      const d = Math.hypot(c.sphere.center.x - cam.x, c.sphere.center.z - cam.z, Math.max(0, cam.y - c.sphere.center.y)) - c.sphere.radius;
      // Za hranicí oblasti může ležet samotné zábradlí bez vzdálené geometrie.
      c.level = bridgeLevel(d, scale, c.level);
      const geometry = c.near ? c.fullId : c.levels[c.level];
      this.batch.setVisible(c.id, geometry >= 0 && d < (c.near ? 95 : max));
      if (geometry >= 0) this.batch.setGeometry(c.id, geometry);
    }
  }

  /**
   * Karlův most: osa spojená z úseků OSM, výškový profil desky (charlesLayout.charlesProfile: od úrovně ulice
   * u mosteckých věží nájezdy na plošinu ve výšce horního konce schodiště z Kampy, 50 schodů nad terénem v patě)
   * a schodiště. `gap` = bod osy, kde na most ústí schodiště, a horní konec schodiště vně mostu (mezera v parapetu).
   */
  private charlesPlan(parts: ArrayLike<number>[], terrain: Terrain): { height: (x: number, z: number) => number; stairs: StairRun[]; gap: { x: number; z: number; ox: number; oz: number } } | null {
    const axis = chainLines(parts.map((p) => ({ p, heights: new Array<number>(p.length / 2).fill(0) })));
    if (!axis) return null;
    const a = axis.p, n = a.length / 2, L = cumLength(a)[n - 1];
    // úroveň ulice za koncem: terén v koncovém vrcholu, nebo 6 m za ním, je-li výš (jako `street` u ostatních mostů)
    const end = (e: number, f: number) => {
      const dx = a[e * 2] - a[f * 2], dz = a[e * 2 + 1] - a[f * 2 + 1], l = Math.hypot(dx, dz) || 1;
      const bx = a[e * 2] + (dx / l) * 6, bz = a[e * 2 + 1] + (dz / l) * 6;
      const h = terrain.heightAt(a[e * 2], a[e * 2 + 1]);
      return (terrain.isWater(bx, bz) ? h : Math.max(h, terrain.heightAt(bx, bz))) + 0.15;
    };
    const endA = end(0, 1), endB = end(n - 1, n - 2);
    const deck: DeckLine = { pts: a, heights: axis.heights, hw: CHARLES_HW };
    const flights = KAMPA_STAIRS.map((f) => ({ from: toLocal(f.from[0], f.from[1]), to: toLocal(f.to[0], f.to[1]), steps: f.steps }));
    const stairs = stairRuns(flights, terrain.heightAt(flights[0].from[0], flights[0].from[1]), deck);
    if (!stairs.length) return null;
    const top = stairs[stairs.length - 1].ha;
    const last = stairs[stairs.length - 1], g = nearestOnDeck([deck], last.bx, last.bz)!;
    return {
      height: (x, z) => charlesProfile(nearestOnDeck([deck], x, z)!.s, L, endA, endB, top),
      stairs,
      gap: { x: g.px, z: g.pz, ox: last.ax, oz: last.az },
    };
  }

  /**
   * Roh mezi koncem parapetu Karlova mostu a vnitřní stěnou horního ramene. Kolize vede po nakreslené hraně
   * nástupu a od parapetu nejvýš 0,3 m, aby neviditelná zeď nepřesáhla kresbu.
   */
  private closeKampaWedge(runs: StairRun[]): void {
    if (runs.length < 7) return;
    this.kampaLandingJoins.length = 0;
    const pad = runs[runs.length - 1];
    const top = Math.max(...runs.map((r) => r.hb)) + 1.2;
    const pdx = pad.bx - pad.ax, pdz = pad.bz - pad.az, plen = Math.hypot(pdx, pdz) || 1;
    const pnx = -pdz / plen, pnz = pdx / plen;
    const closest = (x: number, z: number, ax: number, az: number, bx: number, bz: number) => {
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
      let t = ((x - ax) * dx + (z - az) * dz) / l2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      return { x: ax + dx * t, z: az + dz * t, t };
    };
    for (const i of [2, 5]) {
      const r = runs[i];
      const dx = r.bx - r.ax, dz = r.bz - r.az, len = Math.hypot(dx, dz) || 1, ux = dx / len, uz = dz / len;
      const mx = (r.ax + r.bx) / 2, mz = (r.az + r.bz) / 2;
      let nx = -uz, nz = ux;
      const hit = nearestOnDeck(this.named.filter((l) => l.name === 'Karlův most'), mx, mz);
      if (hit && nx * (mx - hit.px) + nz * (mz - hit.pz) < 0) { nx = -nx; nz = -nz; }
      const end = len - pad.hw, o = -r.hw;
      const sx = r.ax + ux * end + nx * o, sz = r.az + uz * end + nz * o;
      let px = 0, pz = 0, best = Infinity, base = r.hb;
      for (const g of this.deckGuards) {
        for (const [x, z, y] of [[g.ax, g.az, g.base], [g.bx, g.bz, g.endBase ?? g.base]] as const) {
          const d = Math.hypot(x - sx, z - sz);
          if (d < best) { best = d; px = x; pz = z; base = y; }
        }
      }
      if (best > 2 || best < 1e-3) continue;
      let edge = { ax: 0, az: 0, bx: 0, bz: 0, d: Infinity };
      for (const side of [-1, 1]) {
        const ax = pad.ax + pnx * pad.hw * side, az = pad.az + pnz * pad.hw * side;
        const bx = pad.bx + pnx * pad.hw * side, bz = pad.bz + pnz * pad.hw * side;
        const d = Math.hypot(closest(sx, sz, ax, az, bx, bz).x - sx, closest(sx, sz, ax, az, bx, bz).z - sz);
        if (d < edge.d) edge = { ax, az, bx, bz, d };
      }
      const stairHit = closest(sx, sz, edge.ax, edge.az, edge.bx, edge.bz);
      const parapetHit = closest(px, pz, edge.ax, edge.az, edge.bx, edge.bz);
      this.walls.push({
        ax: stairHit.x, az: stairHit.z, bx: parapetHit.x, bz: parapetHit.z,
        base: base - 0.5, top,
      });
      const kampa = Math.hypot(edge.ax - px, edge.az - pz) >= Math.hypot(edge.bx - px, edge.bz - pz)
        ? { x: edge.ax, z: edge.az } : { x: edge.bx, z: edge.bz };
      this.kampaLandingJoins.push({ kx: kampa.x, kz: kampa.z, px, pz, y: base });
      const gap = Math.hypot(parapetHit.x - px, parapetHit.z - pz);
      if (gap > 1e-3) {
        const reach = Math.min(0.3, gap);
        const bx = px + ((parapetHit.x - px) / gap) * reach;
        const bz = pz + ((parapetHit.z - pz) / gap) * reach;
        this.walls.push({ ax: px, az: pz, bx, bz, base: base - 0.5, top });
        // Zbylá škvíra k hraně nástupu zůstává u nakreslené podesty.
        if (gap - reach > 1e-3) this.walls.push({
          ax: bx, az: bz, bx: parapetHit.x, bz: parapetHit.z, base: base - 0.5, top,
        });
      }
    }
  }

  /**
   * Zábradlí schodů na Kampu podle dnešního stavu: kovové pruty na straně ke Kampě, podesty, nástup a roh
   * u parapetu. Strana horních ramen k mostu i okraj mezipodesty k mostu zůstávají kamenné. Madla jsou
   * stejná jako u věže, pruty mají týž rozměr a rozestup, kreslí se však čtyřmi stěnami kvůli rozpočtu.
   */
  private addKampaRails(
    runs: StairRun[],
    railGeo: THREE.BufferGeometry[],
    stoneGeo: THREE.BufferGeometry[],
    farGeo: THREE.BufferGeometry[],
  ): void {
    if (runs.length < 7) return;
    const charles = this.named.find((line) => line.name === 'Karlův most');
    if (!charles) return;
    const railBefore = railGeo.length, stoneBefore = stoneGeo.length;
    const deck = { pts: charles.pts, heights: charles.heights, hw: charles.hw };
    const foot = runs[0];
    const lines: { ax: number; az: number; bx: number; bz: number; ha: number; hb: number }[] = [];
    const frame = (r: StairRun) => {
      const dx = r.bx - r.ax, dz = r.bz - r.az, len = Math.hypot(dx, dz) || 1;
      const ux = dx / len, uz = dz / len;
      const mx = (r.ax + r.bx) / 2, mz = (r.az + r.bz) / 2;
      let nx = -uz, nz = ux;
      const hit = nearestOnDeck([deck], mx, mz);
      if (hit && nx * (mx - hit.px) + nz * (mz - hit.pz) < 0) { nx = -nx; nz = -nz; }
      return { ux, uz, nx, nz, len };
    };
    const push = (ax: number, az: number, bx: number, bz: number, ha: number, hb: number) => {
      if (Math.hypot(bx - ax, bz - az) < 0.05) return;
      lines.push({ ax, az, bx, bz, ha, hb });
    };
    runs.forEach((r, i) => {
      if (i === runs.length - 1) return;
      const { ux, uz, nx, nz, len } = frame(r);
      const kind = i % 3;
      if (kind === 0) {
        const o = r.hw, pad = runs[i + 1], edge = len - pad.hw;
        // Stupně končí na hraně podesty; dál je madlo vodorovně ve výšce hb.
        push(r.ax + nx * o, r.az + nz * o, r.ax + ux * edge + nx * o, r.az + uz * edge + nz * o, r.ha, r.hb);
        push(r.ax + ux * edge + nx * o, r.az + uz * edge + nz * o, r.ax + ux * (len + r.hw) + nx * o, r.az + uz * (len + r.hw) + nz * o, r.hb, r.hb);
      } else if (kind === 2) {
        const o = r.hw, pad = runs[runs.length - 1], edge = len - pad.hw;
        push(r.ax + ux * r.hw + nx * o, r.az + uz * r.hw + nz * o, r.ax + ux * edge + nx * o, r.az + uz * edge + nz * o, r.ha, r.hb);
        push(r.ax + ux * edge + nx * o, r.az + uz * edge + nz * o, r.bx + nx * o, r.bz + nz * o, r.hb, r.hb);
      } else {
        const mx = (r.ax + r.bx) / 2, mz = (r.az + r.bz) / 2;
        const side = -uz * (mx - foot.ax) + ux * (mz - foot.az) >= 0 ? 1 : -1;
        const px = -uz * side * r.hw, pz = ux * side * r.hw;
        push(r.ax - ux * r.hw + px, r.az - uz * r.hw + pz, r.bx + ux * r.hw + px, r.bz + uz * r.hw + pz, r.ha, r.hb);
      }
    });
    // Nástup: zábradlí od rohu ke Kampě ke sloupku u parapetu. Mezera k parapetu je kamenná zídka.
    const walls: { ax: number; az: number; bx: number; bz: number; y: number }[] = [];
    {
      const pad = runs[6];
      const { nx, nz } = frame(pad);
      for (const side of [-1, 1]) {
        const kx = pad.ax + nx * pad.hw * side, kz = pad.az + nz * pad.hw * side;
        const bx = pad.bx + nx * pad.hw * side, bz = pad.bz + nz * pad.hw * side;
        let join = this.kampaLandingJoins[0], best = Infinity;
        for (const item of this.kampaLandingJoins) {
          const d = Math.hypot(item.px - bx, item.pz - bz);
          if (d < best) { best = d; join = item; }
        }
        if (!join) continue;
        const ex = bx - kx, ez = bz - kz, el = Math.hypot(ex, ez) || 1;
        const along = ((join.px - kx) * ex + (join.pz - kz) * ez) / el;
        const postAlong = Math.max(0.6, along - 0.4);
        const qx = kx + ex / el * postAlong, qz = kz + ez / el * postAlong;
        push(kx, kz, qx, qz, pad.ha, pad.ha);
        walls.push({ ax: join.px, az: join.pz, bx: qx, bz: qz, y: pad.ha });
      }
    }

    const posts = new Map<string, { x: number; z: number; y: number }>();
    const mark = (x: number, z: number, y: number) => {
      const key = `${x.toFixed(2)},${z.toFixed(2)}`;
      const prev = posts.get(key);
      if (!prev || y > prev.y) posts.set(key, { x, z, y });
    };
    for (const line of lines) {
      mark(line.ax, line.az, line.ha);
      mark(line.bx, line.bz, line.hb);
    }
    for (const line of lines) {
      const dx = line.bx - line.ax, dz = line.bz - line.az, gap = Math.hypot(dx, dz);
      const rise = line.hb - line.ha, pitch = Math.atan2(rise, gap);
      const yaw = Math.atan2(dx, dz);
      for (const h of [0.16, 1.06]) {
        // Čtyři boční stěny: čela 6 × 8 cm v rozpočtu nejsou vidět, index kvádru se nesmí měnit.
        const rail = box(0.06, 0.08, Math.hypot(gap, rise));
        rail.setIndex(Array.from(rail.index!.array).slice(0, 24));
        railGeo.push(rail.rotateX(-pitch).rotateY(yaw)
          .translate((line.ax + line.bx) / 2, (line.ha + line.hb) / 2 + h, (line.az + line.bz) / 2));
      }
      const n = Math.max(1, Math.ceil(gap / 0.22));
      for (let j = 0; j <= n; j++) {
        const t = j / n, px = line.ax + dx * t, pz = line.az + dz * t;
        if ([...posts.values()].some((post) => Math.hypot(post.x - px, post.z - pz) < 0.16)) continue;
        railGeo.push(railBar(px, line.ha + rise * t + 0.55, pz));
      }
      farGeo.push(sideWall({ ax: line.ax, az: line.az, bx: line.bx, bz: line.bz, ha: line.ha, hb: line.hb, hw: 0 }, 0, 1.1, 0.1));
    }
    for (const post of posts.values()) {
      stoneGeo.push(box(0.28, 1.38, 0.28).translate(post.x, post.y + 0.69, post.z));
    }
    for (const wall of walls) {
      const seg = { ax: wall.ax, az: wall.az, bx: wall.bx, bz: wall.bz, ha: wall.y, hb: wall.y, hw: 0 };
      stoneGeo.push(kampaMasonry(sideWall(seg, 0, 1.1, 0.5, 0, 0), CHARLES_STONE.wall));
      stoneGeo.push(kampaMasonry(sideWall(seg, 0, 0.14, 0.6, 1.1, 0), CHARLES_STONE.wall));
      farGeo.push(sideWall(seg, 0, 1.24, 0.5, 0, 0));
    }
    const tris = (geos: THREE.BufferGeometry[]) => geos.reduce((n, g) => n + (g.index ? g.index.count : g.attributes.position.count) / 3, 0);
    this.kampaRailLines.length = 0;
    this.kampaRailLines.push(...lines);
    this.kampaRailPosts.length = 0;
    this.kampaRailPosts.push(...posts.values());
    this.kampaRailTriangles = {
      close: tris(railGeo.slice(railBefore)) + tris(stoneGeo.slice(stoneBefore)),
      far: tris(farGeo),
    };
  }

  /**
   * Schodiště na Kampu: ramena po schodech (kvádr od terénu po stupeň), podesty a nástup jako plné bloky; plochy
   * pro výšku povrchu (deckAt, po rameni plynulý sklon) a stěny kolize na volných stranách (vnější strana dolních
   * ramen kromě paty, obě strany horních ramen až k nástupu, okraje podest). Strana horních ramen ke Kampě drží
   * i chodce na dolním rameni, který by jinak vešel do plné střední zdi.
   */
  /** Schodiště ze Saské má samostatné rameno a krátkou podestu u parapetu. */
  private addSaskaStair(terrain: Terrain, stone: THREE.BufferGeometry[], rails: THREE.BufferGeometry[]): void {
    const { ax, az, bx, bz, hw, steps } = SASKA_STAIR;
    const hb = this.deckAt(SASKA_LANDING.x, SASKA_LANDING.z);
    if (hb === null) return;
    const ha = terrain.heightAt(ax, az) + 0.03;
    const stair = { ax, az, bx, bz, ha, hb, hw };
    const f = deckFrame(ax, az, bx, bz);
    const depth = f.length / steps + 1e-5, rise = Math.abs(hb - ha) / steps + 1e-5;
    for (const step of stairTreads(stair, depth, rise)) {
      stone.push(kampaMasonry(gradedSlab(step, step.ha - ha + 0.08), KAMPA_STAIR_TOP));
    }
    const footprint = rectDeckFloor(stair);
    const treadHeight = stairFloor(stair, depth, rise);
    this.addSeg({ ...stair, floorAt: (x, z) => footprint(x, z) === null ? null : treadHeight(x, z) });
    const landing = { ax: bx, az: bz + 0.14, bx: SASKA_LANDING.x, bz: SASKA_LANDING.z, ha: hb, hb, hw };
    stone.push(kampaMasonry(gradedSlab(landing, 0.42), CHARLES_PAVING));
    this.addSeg({ ...landing, floorAt: rectDeckFloor(landing) });
    // Budova přiléhá k západní straně ramene. Východní stranu chrání nízký kámen s madlem.
    const side = -hw;
    const wall = { ...stair, ax: ax + f.uz * side, az: az - f.ux * side, bx: bx + f.uz * side, bz: bz - f.ux * side };
    stone.push(kampaMasonry(sideWall(wall, 0, 0.22, 0.18), CHARLES_STONE.wall));
    addOpenBridgeRail(rails, wall, 0, 1.8, true);
    this.deckGuards.push({
      ax: wall.ax, az: wall.az, bx: wall.bx, bz: wall.bz,
      base: ha - 0.1, endBase: hb - 0.1, top: ha + 1.1, topB: hb + 1.1, id: -1, deckGuard: true,
    });
  }

  private addStairs(runs: StairRun[], terrain: Terrain, out: THREE.BufferGeometry[]): void {
    const before = out.length;
    const top = Math.max(...runs.map((r) => r.hb)) + 1.2;
    const foot = runs[0];
    runs.forEach((r, i) => {
      const dx = r.bx - r.ax, dz = r.bz - r.az, len = Math.hypot(dx, dz) || 1, ux = dx / len, uz = dz / len;
      const base = Math.min(terrain.heightAt(r.ax, r.az), terrain.heightAt(r.bx, r.bz)) - 0.5;
      const ang = Math.atan2(dx, dz);
      const block = (t0: number, t1: number, y: number, extra: number, pad?: StairRun) => {
        const l = (t1 - t0) * len + extra;
        const g = new THREE.BoxGeometry(r.hw * 2, y - base, l);
        if (pad) {
          // Horní podesta není přesně kolmá na obě ramena. Dorovnej čelo posledního
          // stupně k jejímu boku i v rozích, aby mezi kvádry nezbyl klín.
          const px = pad.bx - pad.ax, pz = pad.bz - pad.az;
          const slope = (px * ux + pz * uz) / (px * uz - pz * ux);
          const pos = g.getAttribute('position');
          for (let v = 0; v < pos.count; v++) if (pos.getZ(v) > 0) {
            pos.setZ(v, l / 2 - extra / 2 + slope * pos.getX(v) + pad.hw * (1 - Math.hypot(1, slope)));
          }
          g.computeVertexNormals();
        }
        g.rotateY(ang);
        const t = (t0 + t1) / 2;
        g.translate(r.ax + dx * t, (y + base) / 2, r.az + dz * t);
        if (i === runs.length - 1) clipKampaLanding(g, this.charlesBody);
        out.push(kampaMasonry(g, i === runs.length - 1 ? CHARLES_PAVING : KAMPA_STAIR_TOP));
      };
      if (r.steps > 0) {
        // Rameno končí na hraně podesty. Horní ramena také začínají až za mezipodestou.
        const upper = i % 3 === 2, pad = runs[upper ? runs.length - 1 : i + 1];
        const start = upper ? r.hw : 0, end = len - pad.hw;
        const edge = (k: number) => (start + (end - start) * k / r.steps) / len;
        for (let k = 0; k < r.steps; k++) {
          block(edge(k), edge(k + 1), r.ha + ((r.hb - r.ha) * (k + 1)) / r.steps, 0.02, k + 1 === r.steps ? pad : undefined);
        }
        this.addSeg({ ...r, ax: r.ax + ux * start, az: r.az + uz * start, bx: r.ax + ux * end, bz: r.az + uz * end });
      } else {
        block(0, 1, r.ha, r.hw * 2);
        // Boční přesah běžné desky by zvedal chodce ještě před posledním stupněm.
        this.addSeg({ ...r, floorAt: (x, z) => {
          const along = (x - r.ax) * ux + (z - r.az) * uz;
          const across = (z - r.az) * ux - (x - r.ax) * uz;
          return along >= -r.hw && along <= len + r.hw && Math.abs(across) <= r.hw ? r.ha : null;
        } });
      }
      // normála ramene směrem od osy mostu
      const mx = (r.ax + r.bx) / 2, mz = (r.az + r.bz) / 2;
      let nx = -uz, nz = ux;
      const h = nearestOnDeck(this.named.filter((l) => l.name === 'Karlův most'), mx, mz);
      if (h && nx * (mx - h.px) + nz * (mz - h.pz) < 0) { nx = -nx; nz = -nz; }
      const wall = (t0: number, t1: number, side: number) => {
        const o = r.hw * side;
        this.walls.push({ ax: r.ax + ux * t0 + nx * o, az: r.az + uz * t0 + nz * o, bx: r.ax + ux * t1 + nx * o, bz: r.az + uz * t1 + nz * o, base: base - 0.5, top });
      };
      const kind = i % 3;
      if (i === runs.length - 1) return;
      if (kind === 0) wall(1.6, len + r.hw, 1);
      else if (kind === 2) {
        wall(-r.hw, len - runs[runs.length - 1].hw, -1);
        // Ke Kampě od hrany mezipodesty až k nástupu, aby zůstal volný přechod z podesty na rameno.
        wall(r.hw, len, 1);
      }
      else {
        // podesta: okraj na straně od paty schodiště
        const side = -uz * (mx - foot.ax) + ux * (mz - foot.az) >= 0 ? 1 : -1;
        const px = -uz * side * r.hw, pz = ux * side * r.hw;
        this.walls.push({ ax: r.ax - ux * r.hw + px, az: r.az - uz * r.hw + pz, bx: r.bx + ux * r.hw + px, bz: r.bz + uz * r.hw + pz, base: base - 0.5, top });
      }
    });
    this.kampaStairTriangles = out.slice(before).reduce((n, g) => n + (g.index ? g.index.count : g.attributes.position.count) / 3, 0);
  }

  /** Souvislá plocha na opěrné zdi (`malovankaPlates.ts`): vršek, boky, podhled, vozovky a jedno zábradlí po volném okraji. */
  private addPlate({ plate, grid, floor }: { plate: (typeof MALOVANKA_PLATES)[number]; grid: ReturnType<typeof plateGrid>; floor: (x: number, z: number) => number | null },
    terrain: Terrain, deck: THREE.BufferGeometry[], soffit: THREE.BufferGeometry[], asphalt: THREE.BufferGeometry[], fence: RailPiece[]): void {
    const THICK = 0.6, up = [0, 1, 0], down = [0, -1, 0], low = (r: number[][]) => r.map(([x, y, z]) => [x, y - THICK, z]);
    // dlažbu, vozovku a obrubníky kreslí silniční síť (roadGeometry.ts), deska pod nimi je vidět jen z dálky, kde síť mizí
    const sunk = grid.map((r) => r.map(([x, y, z]) => [x, y - 0.06, z]));
    for (let i = 1; i < grid.length; i++) {
      deck.push(strip(sunk[i], sunk[i - 1], grid[i].map(() => up)));
      soffit.push(strip(low(grid[i]), low(grid[i - 1]), grid[i].map(() => down)));
    }
    const line = plateOutline(grid);
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]], len = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (len < 1e-6) continue;
      // obvod běží proti směru hodin při pohledu shora se z dolů: ven míří pravá normála (dz, −dx)
      const nx = (b[2] - a[2]) / len, nz = -(b[0] - a[0]) / len;
      deck.push(strip(low([a, b]), [a, b], [[nx, 0, nz], [nx, 0, nz]]));
      const x = (a[0] + b[0]) / 2 + nx * 0.6, z = (a[2] + b[2]) / 2 + nz * 0.6, y = (a[1] + b[1]) / 2, dock = this.deckAt(x, z);
      if (terrain.heightAt(x, z) > y - 0.6 || (dock !== null && Math.abs(dock - y) < 1)) continue;
      fence.push({ ax: a[0] - nx * 0.1, az: a[2] - nz * 0.1, bx: b[0] - nx * 0.1, bz: b[2] - nz * 0.1, ha: a[1], hb: b[1] });
    }
    const xs = line.map((p) => p[0]), zs = line.map((p) => p[2]);
    this.addSeg({ ax: Math.min(...xs), az: Math.min(...zs), bx: Math.max(...xs), bz: Math.max(...zs), ha: 0, hb: 0, hw: 0, floorAt: floor });
    for (const p of plate.axes) for (let i = 2; i < p.length; i += 2) {
      const n = Math.ceil(Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) / 1.5), at = (k: number, j: number) => p[i - 2 + j] + (p[i + j] - p[i - 2 + j]) * k / n;
      for (let k = 0; k < n; k++) {
        const s = { ax: at(k, 0), az: at(k, 1), bx: at(k + 1, 0), bz: at(k + 1, 1), hw: 0, ha: 0, hb: 0 };
        s.ha = floor(s.ax, s.az) ?? floor(s.bx, s.bz) ?? 0; s.hb = floor(s.bx, s.bz) ?? s.ha;
        for (const o of [-2.4375, -0.8125, 0.8125, 2.4375]) asphalt.push(topStrip(s, o, 1.625, -0.01, floor, i + 2 < p.length && k === n - 1 ? 0.8 : 0.1));
      }
    }
  }

  private addCertovka(terrain: Terrain, paving: THREE.BufferGeometry[], deck: THREE.BufferGeometry[],
    masonry: THREE.BufferGeometry[], stone: THREE.BufferGeometry[], metal: THREE.BufferGeometry[]): void {
    const ground = (x: number, z: number) => terrain.heightAt(x, z);
    const { span, west, east, underside } = certovkaBridgeProfile(terrain.waterLevelAsl, ground);
    this.addSeg({ ...west, clipStartCap: true });
    this.addSeg({ ...span, clipStartCap: true, clipEndCap: true });
    this.addSeg(east[0]);
    this.addSeg({ ...east[1], clipEndCap: true });

    const parts = [west, span, ...east];
    const headings = parts.map(s => deckFrame(s.ax, s.az, s.bx, s.bz));
    const joint = (a: number, b: number) => {
      const first = headings[a], next = headings[b];
      const m = 1 + first.ux * next.ux + first.uz * next.uz;
      return [(first.uz + next.uz) / m, -(first.ux + next.ux) / m];
    };
    const edges = [joint(0, 0), joint(1, 1), joint(1, 1), joint(2, 3), joint(3, 3)];
    for (const [i, s] of parts.entries()) {
      const corners = (side: number) => [s.ax, s.bx].map((x, end) => {
        const [nx, nz] = edges[i + end];
        return [x + nx * s.hw * side, end ? s.hb : s.ha, (end ? s.bz : s.az) + nz * s.hw * side];
      });
      const a = corners(1), b = corners(-1);
      const top = [0, 1, 0];
      paving.push(strip(a, b, [top, top]));
      const foot = (row: number[][]) => row.map(([x, y, z]) => [
        x, s === span ? underside : Math.min(y - 0.08, ground(x, z) - 0.08), z,
      ]);
      const { uz, ux } = headings[i];
      const outer = [uz, 0, -ux], inner = [-uz, 0, ux];
      const lowA = foot(a), lowB = foot(b);
      masonry.push(strip(lowA, a, [outer, outer]), strip(lowB, b, [inner, inner]));
      if (s === span) {
        deck.push(strip(lowA, lowB, [[0, -1, 0], [0, -1, 0]]));
        const west = [-ux, 0, -uz], east = [ux, 0, uz];
        masonry.push(strip([lowA[0], lowB[0]], [a[0], b[0]], [west, west]));
        masonry.push(strip([lowA[1], lowB[1]], [a[1], b[1]], [east, east]));
      }
    }

    // Na jihu zděný parapet, k mlýnu nízký sokl s průhledným zábradlím.
    const { ux, uz, length } = deckFrame(span.ax, span.az, span.bx, span.bz);
    const offset = span.hw - 0.25;
    stone.push(certovkaParapet(span, -offset, 1.1, 0.5), certovkaParapet(span, offset, 0.3, 0.42));
    metal.push(sideWall(span, offset, 0.06, 0.055, 1.04));
    for (let t = 0.04; t < 0.98; t += 0.045) {
      metal.push(sideWall(subSeg(span, t, t + 0.035 / length), offset, 0.77, 0.045, 0.3, 0));
    }
    for (const o of [-offset + 0.25, offset - 0.21]) {
      this.walls.push({
        ax: span.ax + uz * o, az: span.az - ux * o, bx: span.bx + uz * o, bz: span.bz - ux * o,
        base: Math.min(span.ha, span.hb), top: Math.max(span.ha, span.hb) + 1.1,
      });
    }
  }

  /** Přístavní můstek: tenká deska, otevřené zábradlí a ponton. Kolize končí přesně s deskou. */
  private addGangway(dock: Gangway, way: number, hw: number, terrain: Terrain,
    deckGeo: THREE.BufferGeometry[], railGeo: THREE.BufferGeometry[], fillBends: boolean): void {
    const { p, heights, pontoon } = dock, n = heights.length;
    if (dock.atWall) this.quayGates.push({ x: p[0], z: p[1], half: (hw - 0.06) / Math.max(0.5, dock.atWall), y: heights[0] });
    const guard = (ax: number, az: number, bx: number, bz: number, ha: number, hb: number) => {
      addOpenBridgeRail(railGeo, { ax, az, bx, bz, ha, hb, hw: 0 }, 0);
      this.walls.push({ ax, az, bx, bz, base: Math.min(ha, hb), top: Math.max(ha, hb) + 1 });
    };
    for (let i = 0; i < n - 1; i++) {
      const seg: DeckSeg = { ax: p[2 * i], az: p[2 * i + 1], bx: p[2 * i + 2], bz: p[2 * i + 3],
        ha: heights[i], hb: heights[i + 1], hw, way, clipStartCap: i === 0 && dock.atQuay, clipEndCap: i === n - 2 };
      this.addSeg(seg);
      const thickness = 0.2;
      deckGeo.push(gradedSlab(seg, thickness));
      const { ux, uz } = deckFrame(seg.ax, seg.az, seg.bx, seg.bz);
      if (fillBends && i < n - 2) {
        const { bx: ox, bz: oz, hb: y } = seg;
        const next = deckFrame(ox, oz, p[2 * i + 4], p[2 * i + 5]);
        const turn = ux * next.uz - uz * next.ux;
        if (Math.abs(turn) > 1e-4) {
          // Obdélníkové díly se na vnější straně lomu rozcházejí. Doplň jen chybějící kout.
          const side = Math.sign(turn) * hw;
          const ax = ox + uz * side, az = oz - ux * side;
          const bx = ox + next.uz * side, bz = oz - next.ux * side;
          deckGeo.push(wedgePrism(ox, oz, ax, az, bx, bz, y, thickness));
          this.addSeg({
            ax: Math.min(ox, ax, bx), az: Math.min(oz, az, bz),
            bx: Math.max(ox, ax, bx), bz: Math.max(oz, az, bz),
            ha: y, hb: y, hw: 0, floorAt: triangleDeckFloor(ox, oz, ax, az, bx, bz, y),
          });
        }
      }
      // Přes hranu zdi sahá zábradlí až k zábradlí nábřeží, které stojí 0,2 m za ní.
      const back = i === 0 && dock.atWall ? 0.25 : 0;
      for (const o of [hw - 0.06, 0.06 - hw]) {
        if (back) guard(seg.ax + uz * o - ux * back, seg.az - ux * o - uz * back, seg.ax + uz * o, seg.az - ux * o, seg.ha, seg.ha);
        guard(seg.ax + uz * o, seg.az - ux * o, seg.bx + uz * o, seg.bz - ux * o, seg.ha, seg.hb);
      }
    }
    const x = p[2 * n - 2], z = p[2 * n - 1], h = heights[n - 1];
    const { ux, uz } = deckFrame(p[2 * n - 4], p[2 * n - 3], x, z);
    if (!pontoon) return;
    const deck: DeckSeg = { ...pontoon, way, clipStartCap: true, clipEndCap: true };
    this.addSeg(deck);
    // Těleso sahá pod hladinu, ale ne pod dno mělčiny.
    const water = h - FLOATING_FREEBOARD, depth = FLOATING_FREEBOARD + 0.5;
    deckGeo.push(gradedSlab(deck, depth));
    const at = (o: number, d: number): [number, number] => [x + uz * o + ux * d, z + uz * d - ux * o];
    const w = deck.hw - 0.06, end = Math.hypot(deck.bx - x, deck.bz - z) - 0.06;
    const outline = [at(hw - 0.06, 0.06), at(w, 0.06), at(w, end), at(-w, end), at(-w, 0.06), at(0.06 - hw, 0.06)];
    for (let i = 0; i < outline.length - 1; i++) guard(...outline[i], ...outline[i + 1], h, h);
    // Trup pontonu zastaví loď i plavce; po palubě nad ním se chodí volně.
    const hull = [at(-deck.hw, 0), at(deck.hw, 0), at(deck.hw, end), at(-deck.hw, end)];
    for (let i = 0; i < 4; i++) {
      const [ax, az] = hull[i], [bx, bz] = hull[(i + 1) % 4];
      this.walls.push({ ax, az, bx, bz, base: Math.min(water - 0.5, terrain.heightAt(ax, az)), top: h - 0.1 });
    }
  }

  /** průchody v zábradlí nábřežních zdí, kterými se jde na přístavní můstky */
  readonly quayGates: QuayGate[] = [];

  /** Kolize nájezdu, kterým se dlažba Karlova mostu dotáhne k břehu. Původní osa pilířů se nemění. */
  private addCharlesApproaches(chain: { p: number[]; heights: number[] }, paving: CharlesPaving): void {
    const same = (i: number, j: number) => Math.hypot(paving.p[i * 2] - chain.p[j * 2], paving.p[i * 2 + 1] - chain.p[j * 2 + 1]) < 0.05;
    const stairAt = paving.cross ? (x: number, z: number) => charlesBankAt(paving, x, z) : undefined;
    const clipEnd = (x: number, z: number) => {
      for (const s of this.segsAt(x, z)) {
        if (Math.hypot(s.ax - x, s.az - z) < 0.05) s.clipStartCap = true;
        if (Math.hypot(s.bx - x, s.bz - z) < 0.05) s.clipEndCap = true;
      }
    };
    let head = 0;
    while (head < paving.heights.length && !same(head, 0)) head++;
    if (head) clipEnd(chain.p[0], chain.p[1]);
    for (let i = 0; i < head; i++) this.addSeg({
      ax: paving.p[i * 2], az: paving.p[i * 2 + 1], bx: paving.p[i * 2 + 2], bz: paving.p[i * 2 + 3],
      ha: paving.heights[i], hb: paving.heights[i + 1], hw: CHARLES_HW, clipStartCap: true, stairAt,
    });
    let tail = paving.heights.length - 1;
    const last = chain.heights.length - 1;
    while (tail > 0 && !same(tail, last)) tail--;
    if (tail < paving.heights.length - 1) {
      clipEnd(chain.p[last * 2], chain.p[last * 2 + 1]);
      // Půlmetrové úseky by bod 2,7 m od osy braly jako čepici a vyhrál by starší konec mostu.
      const end = paving.heights.length - 1;
      const north = paving.north ? Math.max(CHARLES_HW, ...paving.north) : CHARLES_HW;
      this.addSeg({
        ax: paving.p[tail * 2], az: paving.p[tail * 2 + 1], bx: paving.p[end * 2], bz: paving.p[end * 2 + 1],
        ha: paving.heights[tail], hb: paving.heights[end], hw: north, clipEndCap: true,
        floorAt: (x, z) => {
          const dx = paving.p[end * 2] - paving.p[tail * 2], dz = paving.p[end * 2 + 1] - paving.p[tail * 2 + 1], l2 = dx * dx + dz * dz || 1;
          const raw = ((x - paving.p[tail * 2]) * dx + (z - paving.p[tail * 2 + 1]) * dz) / l2;
          if (raw < -1e-6 || raw > 1 + 1e-6) return null;
          return charlesBankAt(paving, x, z);
        },
      });
    }
  }

  /** Výška dlažby nájezdu u věže, nebo null mimo ni. Pod vysokými oblouky mostu vrací null. */
  charlesApproachDeckAt(x: number, z: number): number | null {
    const paving = this.charlesBody?.paving;
    if (!paving?.cross || !paving.body) return null;
    const box = paving.approachBox ?? (paving.approachBox = charlesApproachBox(paving));
    if (x < box[0] || z < box[1] || x > box[2] || z > box[3]) return null;
    return charlesApproachBankAt(paving, x, z);
  }

  /** Kamenný parapet severních zdí OSM, kovová branka v mezeře a jižní parapet nad spádem k vodě. */
  private addCharlesApproachRails(chain: { p: number[] }, paving: CharlesPaving, terrain: Terrain, stoneGeo: THREE.BufferGeometry[], copingGeo: THREE.BufferGeometry[], railGeo: THREE.BufferGeometry[], pierGeo: THREE.BufferGeometry[], southWall: [number, number, number, number][]): void {
    const heightAt = (x: number, z: number) => this.deckAt(x, z) ?? terrain.heightAt(x, z);
    const lift = (x: number, z: number): [number, number, number] => [x, z, heightAt(x, z)];
    const { runs, gate } = charlesApproachWallLines();
    const north = runs.map((run) => sinkApproachFeet(terrain, feetAlong(terrain, densifyWall(run.map(([x, z]) => lift(x, z))))));
    const gateA = lift(gate[0][0], gate[0][1]), gateB = lift(gate[1][0], gate[1][1]);
    const addStone = (pts: [number, number, number, number][]) => {
      for (let i = 0; i + 1 < pts.length; i++) {
        const seg = wallSeg(pts[i], pts[i + 1]);
        if (Math.hypot(seg.bx - seg.ax, seg.bz - seg.az) < 0.05) continue;
        this.parapet(seg, 0, 1.24);
        this.walls.push({ ax: seg.ax, az: seg.az, bx: seg.bx, bz: seg.bz, base: Math.min(pts[i][3], pts[i + 1][3]), top: Math.max(seg.ha, seg.hb) + 1.24 });
      }
      if (pts.length > 1) {
        stoneGeo.push(charlesPart(tinted(miterWall(pts, 1.1, 0.5), CHARLES_STONE.wall)));
        copingGeo.push(charlesPart(miterWall(pts, 0.14, 0.6, 1.1)));
      }
    };
    for (const run of north) addStone(run);
    if (southWall.length > 1) addStone(southWall);
    const back = this.charlesTerraceBack(terrain);
    const terrace = this.addCharlesTerrace(terrain, pierGeo, railGeo);
    const gseg = wallSeg(gateA, gateB);
    this.walls.push({ ax: gseg.ax, az: gseg.az, bx: gseg.bx, bz: gseg.bz, base: Math.min(gseg.ha, gseg.hb) - 0.2, top: Math.max(gseg.ha, gseg.hb) + 1.24 });
    this.parapet(gseg, 0, 1.24);
    railGeo.push(sideWall(gseg, 0, 0.08, 0.06, 1.02), sideWall(gseg, 0, 0.08, 0.06, 0.12));
    const glen = Math.hypot(gseg.bx - gseg.ax, gseg.bz - gseg.az) || 1, gux = (gseg.bx - gseg.ax) / glen, guz = (gseg.bz - gseg.az) / glen;
    for (let s = 0; s <= glen + 1e-6; s += 0.22) {
      const px = gseg.ax + gux * Math.min(s, glen), pz = gseg.az + guz * Math.min(s, glen), y = gseg.ha + (gseg.hb - gseg.ha) * Math.min(1, s / glen);
      railGeo.push(box(0.04, 1.1, 0.04).translate(px, y + 0.55, pz));
    }
    paving.approach = { north, gate: { ax: gateA[0], az: gateA[1], bx: gateB[0], bz: gateB[1], y: (gateA[2] + gateB[2]) / 2 }, south: southWall, terrace };
    const riverSide = this.charlesTerraceWall(terrain, back, pierGeo);
    terrain.setCharlesFootCut?.(southWall.map(([x, z]) => [x, z]), riverSide);
  }

  /** Zeď náměstí je společná oběma kvalitám i vzdálenému modelu. Zábradlí nahrazuje Ultra zvlášť. */
  private charlesTerraceWall(terrain: Terrain, terrace: CharlesApproach['terrace'], pierGeo: THREE.BufferGeometry[]) {
    const line = simplifyFootLine(terrace.map(([x, z]) => [x, z]));
    if (line.length < 2) return [];
    const surface = (x: number, z: number) => terrain.drawnHeightAt?.(x, z) ?? terrain.heightAt(x, z);
    const wall = line.map(([x, z]): [number, number, number, number] => [x, z, surface(x, z), terrain.waterLevelAt(x, z) - 0.65]);
    const masonry = tinted(miterWall(wall, 0.03, 0.5), new THREE.Color('#302b24'));
    // Na koruně opěry naváže dlažba náměstí, tmavý zůstane jen líc pod klenbou.
    const { normal, color } = masonry.attributes;
    for (let i = 0; i < normal.count; i++) {
      // Krátké severní rameno vystupuje u svahu před bok terasy.
      // Tmavý odstín pod klenbou nepatří na jeho odkrytý líc.
      const z = masonry.attributes.position.getZ(i);
      const northFace = z < archNorth && normal.getZ(i) < -0.8;
      const c = normal.getY(i) > 0.7 ? CHARLES_PAVING
        : northFace || z >= terraceEnd - 0.5 ? CHARLES_STONE.wall : null;
      if (c) color.setXYZ(i, c.r, c.g, c.b);
    }
    pierGeo.push(masonry);
    // Krátké rameno nad přístavištěm sousedí s pevnou zemí. Ořez patří jen k dlouhému líci obrácenému na západ.
    const start = line.findIndex(([, z], i) => i + 1 < line.length && line[i + 1][1] - z > 1);
    if (start < 0) return [];
    const bank = wall.slice(start);
    // Na posledních 14 cm nad hladinou zůstává kámen mokrý. Obě části
    // mají stejný líc a sloučí se s pilíři bez dalšího volání kreslení.
    const wet = bank.map(([x, z, , base]): [number, number, number, number] => [x, z, base + 0.65 + 0.14, base]);
    const foot = wet.map(([x, z, top, base]): [number, number, number, number] => [x, z, base + 1, top]);
    pierGeo.push(tinted(miterWall(foot, 0, 0.82), new THREE.Color('#26241e')),
      tinted(miterWall(wet, 0, 0.82), new THREE.Color('#454a35')));
    for (let i = 1; i < bank.length; i++) {
      const [ax, az, , base] = bank[i - 1], [bx, bz] = bank[i];
      this.walls.push({ ax, az, bx, bz, base, top: Math.max(bank[i - 1][2], bank[i][2]) });
    }
    // Zakryj řez na koncích zdi až pod hladinu. Výška sleduje původní terén, průjezd po vodě se nezúží.
    for (const end of [0, bank.length - 1]) {
      const [x, z, , base] = bank[end], [px, pz] = bank[end ? end - 1 : 1];
      const dx = x - px, dz = z - pz, len = Math.hypot(dx, dz) || 1;
      const cap: typeof wall = [];
      for (let d = 0; d <= CHARLES_FOOT_SIDE1; d += 0.5) {
        const u = x + dx * CHARLES_FOOT_END - Math.abs(dz) * d / len;
        const v = z + dz * CHARLES_FOOT_END + Math.sign(dz) * dx * d / len;
        const y = surface(u, v);
        cap.push([u, v, y, Math.min(base, y - 0.2)]);
        if (y < base) break;
      }
      if (cap.length > 1) pierGeo.push(tinted(miterWall(cap, 0.02, 0.24), CHARLES_STONE.wall));
    }
    return line.slice(start);
  }

  /** Zadní opěra zůstává na hraně pevné země a určuje ořez svahu. */
  private charlesTerraceBack(terrain: Terrain) {
    const surface = (x: number, z: number) => terrain.drawnHeightAt?.(x, z) ?? terrain.heightAt(x, z);
    const support = (x0: number, z0: number): [number, number, number] | null => {
      const dx = -538 - x0, dz = 142 - z0, len = Math.hypot(dx, dz) || 1, ux = dx / len, uz = dz / len;
      for (let d = 0; d <= 10; d += 0.1) {
        const x = x0 + ux * d, z = z0 + uz * d;
        if (terrain.isWater(x, z)) continue;
        const y = surface(x, z), ahead = surface(x + ux * 0.6, z + uz * 0.6);
        if (ahead - y <= 0.10) return [x, z, y];
      }
      return null;
    };
    const raw = densifyWall(CHARLES_NORTH_TERRACE.map(([x, z]) => [x, z, 0] as [number, number, number]));
    const rail: [number, number, number, number][] = [];
    for (const [x0, z0] of raw) {
      const hit = support(x0, z0);
      if (!hit) continue;
      rail.push([hit[0], hit[1], hit[2], hit[2]]);
    }
    return rail;
  }

  private addCharlesTerrace(terrain: Terrain, stone: THREE.BufferGeometry[], railGeo: THREE.BufferGeometry[]) {
    const top = this.deckAt(stairX(stairStart), stairStart) ?? 4.25;
    this.addSeg({ ax: -553, az: terraceStart, bx: -553, bz: stairStart, ha: 4, hb: top, hw: 5,
      floorAt: (x, z) => terraceFloor(x, z, top) });
    const face = (a: number[][], b: number[][], normal: number[], color = CHARLES_STONE.wall) =>
      stone.push(tinted(strip(a, b, a.map(() => normal)), color));
    const shade = new THREE.Color('#706452');
    // Hloubka výklenku u věže je odhad. Kamenné dno je nad hladinou,
    // pod ním zůstává stejný volný prostor pro plavce jako pod schody.
    const bottom = 2.45, east = terraceBack, west = stairX(terraceEnd) + stairWidth / 2;
    const railEnd = [-550.1, 141.3] as [number, number];
    const innerEdge = (z: number) => east + (railEnd[0] - east) * (z - terraceEnd) / (railEnd[1] - terraceEnd);
    const corner = [[west, terraceEnd], [east, terraceEnd], [innerEdge(stairStart), stairStart], [stairX(stairStart) + stairWidth / 2, stairStart]];
    const base = corner.map(([x, z]) => [x, bottom, z]);
    face([base[0], base[1]], [base[3], base[2]], [0, 1, 0], CHARLES_PAVING);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4, [ax, az] = corner[i], [bx, bz] = corner[j];
      const y = (x: number, z: number) => z === terraceEnd ? terraceHeight(x) : top;
      face([base[i], base[j]], [[ax, y(ax, az), az], [bx, y(bx, bz), bz]], [Math.sign(az - bz), 0, Math.sign(bx - ax)]);
      this.walls.push({ ax, az, bx, bz, base: bottom, top: Math.min(y(ax, az), y(bx, bz)) });
    }
    const lip = (z: number) => [terraceWest(z), terraceHeight(terraceWest(z)), z];
    // Dlažba navazuje společnými hranami přes korunu opěry až na
    // náměstí. Čelo opěry leží půl metru před zadní hranou terasy.
    const northAt = (x: number) => terraceStart + (x - terraceWest(terraceStart)) * 2.1 / 9.8;
    const north = northAt(terraceBack);
    const back = (z: number) => [terraceBack, (terrain.drawnHeightAt?.(terraceBack, z) ?? terrain.heightAt(terraceBack, z)) + 0.02, z];
    const start = terraceBack - 1.4, rim = terraceBack - 0.55;
    const edge = (x: number, y: number) => [[x, y, northAt(x)], [x, y, terraceEnd]];
    const flat = edge(start, terraceHeight(start)), crown = edge(rim, 3.98);
    face([lip(terraceStart), lip(terraceEnd)], flat, [-0.065, 1, 0], CHARLES_PAVING);
    face(flat, crown, [-0.14, 1, 0], CHARLES_PAVING);
    face(crown, [back(north), back(terraceEnd)], [-0.04, 1, 0], CHARLES_PAVING);
    const low = (z: number, y: number) => [terraceWest(z), y, z];
    const span = Array.from({ length: 33 }, (_, i) => archNorth + (archSouth - archNorth) * i / 32);
    const soffit = span.map(z => low(z, terraceArch(z)));
    face(soffit, span.map(lip), [-1, 0, -0.25]);
    face(soffit, span.map(z => [terraceBack, terraceArch(z), z]), [0, -1, 0], CHARLES_STONE.vault);
    // Prstenec je lehce vysunutý před líc, spáry probíhají napříč.
    for (let i = 1; i < span.length; i++) {
      const row = [span[i-1] + 0.007, span[i] - 0.007];
      const edge = (h: number) => row.map(z => [terraceWest(z) - 0.045, terraceArch(z) + h, z]);
      face(edge(0), edge(0.48), [-1, 0, -0.25], new THREE.Color(i % 2 ? '#b7aa93' : '#ab9d85'));
    }
    for (const [a, b, sign] of [[terraceStart, archNorth, -1], [archSouth, terraceEnd, 1]]) {
      face([low(a, -0.65), low(b, -0.65)], [lip(a), lip(b)], [-1, 0, -0.25]);
      const z = sign < 0 ? a : b, end = back(sign < 0 ? north : z), foot = lip(z);
      // Čelo musí kopírovat oba zlomy horní desky i na straně u věže.
      const k = sign < 0 ? 0 : 1;
      const profile = [foot, flat[k], crown[k], end];
      face(profile, profile.map(([x, , z]) => [x, -0.65, z]), [0, 0, sign]);
      const inner = sign < 0 ? b : a;
      face([low(inner, -0.65), [terraceBack, -0.65, inner]], [low(inner, terraceArch(inner)), [terraceBack, terraceArch(inner), inner]], [0, 0, -sign], shade);
      this.walls.push({ ax: terraceWest(a), az: a, bx: terraceWest(b), bz: b, base: -1, top: 3.5 });
      for (const k of [a, b]) this.walls.push({ ax: terraceWest(k), az: k, bx: terraceBack, bz: k === terraceStart ? north : k, base: -1, top: 3.5 });
    }
    // Nízké klenutí nechává místo plavci. Loď se před lícem zastaví.
    this.navigationWalls.push({ ax: terraceWest(terraceStart), az: terraceStart, bx: terraceWest(terraceEnd), bz: terraceEnd, base: -1, top: 4 });
    const dz = (stairStart - terraceEnd) / treadCount;
    for (let i = 0; i < treadCount; i++) {
      const z = terraceEnd + (i + 0.5) * dz, y = stairY(z + dz / 2, top);
      // Šikmý okraj mostu zasahuje na východě až za poslední stupeň.
      const landing = i === treadCount - 1 ? 0.55 : 0;
      const h = landing ? y - 0.045 : y;
      const tread = box(stairWidth, h - 2.9, dz + landing).translate(stairX(z), (h + 2.9) / 2, z + landing / 2);
      stone.push(stoneSides(tread, new THREE.Color(i % 2 ? '#b7aa94' : '#c1b6a2').multiplyScalar(0.9)));
      // Opracovaný nos stupně je vidět i při sestupu.
      stone.push(tinted(box(stairWidth, 0.035, 0.045).translate(stairX(z), h - 0.015, z - dz / 2), new THREE.Color('#d1c5ae').multiplyScalar(0.9)));
    }
    const rail: CharlesApproach['terrace'] = [];
    const run = (points: [number, number][]) => {
      for (const [x, z] of densifyWall(points.map(([x, z]) => [x, z, 0]))) {
        const y = this.deckAt(x, z) ?? terrain.drawnHeightAt?.(x, z) ?? terrain.heightAt(x, z);
        rail.push([x, z, y, y]);
      }
    };
    const side = (z: number, sign: number): [number, number] => [stairX(z) + sign * stairWidth / 2, z];
    // Západní zábradlí skončí na vnějším líci šikmého parapetu.
    // Kamenná patka uzavře prostor mezi stupněm a zdí i pro kolizi.
    const footZ = stairStart - 0.4, [footX] = side(footZ, -1);
    const footY = stairY(footZ, top);
    stone.push(stoneSides(box(0.36, footY - 2.9, 0.6).translate(footX - 0.14, (footY + 2.9) / 2, footZ + 0.06), CHARLES_STONE.wall));
    this.addSeg({ ax: footX - 0.32, az: footZ - 0.24, bx: footX + 0.04, bz: footZ + 0.36, ha: footY, hb: footY, hw: 0,
      floorAt: (x, z) => x >= footX - 0.32 && x <= footX + 0.04 && z >= footZ - 0.24 && z <= footZ + 0.36 ? footY : null });
    run([CHARLES_NORTH_TERRACE[0], [terraceBack, north], [terraceWest(terraceStart), terraceStart],
      [terraceWest(terraceEnd), terraceEnd], side(terraceEnd, -1), side(footZ, -1)]);
    // U výklenku zbývalo od posledního sloupku k severnímu pilíři 91 cm.
    // Líc věže (OSM 93479848, rámec oldTownBridge) je při x = −550,1 na z = 142,215.
    run([side(stairStart, 1), side(terraceEnd, 1), [terraceBack, terraceEnd], railEnd, [-550.1, 142.22]]);
    for (let i = 0; i + 1 < rail.length; i++) {
      const seg = wallSeg(rail[i], rail[i + 1]);
      const gap = Math.hypot(seg.bx - seg.ax, seg.bz - seg.az);
      if (gap < 0.05 || gap > 1.6) continue;
      this.parapet(seg, 0, 1.1);
      this.walls.push({ ax: seg.ax, az: seg.az, bx: seg.bx, bz: seg.bz, base: Math.min(rail[i][2], rail[i + 1][2]), top: Math.max(seg.ha, seg.hb) + 1.1 });
      // Madlo otáčíme kolem jeho vlastní osy, jinak se na schodech
      // výškový posun změní v přesah do sousedního pole.
      const rise = seg.hb - seg.ha, pitch = Math.atan2(rise, gap);
      for (const h of [0.16, 1.06]) {
        const bar = box(0.06, 0.08, Math.hypot(gap, rise)).rotateX(-pitch)
          .rotateY(Math.atan2(seg.bx - seg.ax, seg.bz - seg.az))
          .translate((seg.ax + seg.bx) / 2, (seg.ha + seg.hb) / 2 + h, (seg.az + seg.bz) / 2);
        railGeo.push(charlesPart(bar));
      }
      const n = Math.ceil(gap / 0.22);
      for (let j = 0; j <= n; j++) {
        if (j === n && i + 2 < rail.length && Math.hypot(rail[i + 2][0] - seg.bx, rail[i + 2][1] - seg.bz) <= 1.6) continue;
        const t = j / n, px = seg.ax + (seg.bx - seg.ax) * t, pz = seg.az + (seg.bz - seg.az) * t;
        railGeo.push(charlesPart(box(0.04, 1.1, 0.04).translate(px, seg.ha + rise * t + 0.55, pz)));
      }
    }
    // Výšku zábradlí určuje hrana náměstí, proto dno registrujeme až po ní.
    this.addSeg({ ax: west, az: terraceEnd, bx: east, bz: stairStart, ha: bottom, hb: bottom, hw: 0,
      floorAt: (x, z) => x > stairX(z) + stairWidth / 2 + 1e-6 && x < innerEdge(z) - 1e-6 && z > terraceEnd && z < stairStart ? bottom : null });
    return rail;
  }

  /** Jižní zeď staroměstského nájezdu: svislá pata věže do vody a zeď tam, kde okraj dlažby klesá k vodě. */
  private charlesSouthApproachWall(chain: { p: number[] }, paving: CharlesPaving, terrain: Terrain): [number, number, number, number][] {
    const last = chain.p.length / 2 - 1, end = paving.heights.length - 1;
    const x0 = chain.p[last * 2], z0 = chain.p[last * 2 + 1], x1 = paving.p[end * 2], z1 = paving.p[end * 2 + 1];
    const span = Math.hypot(x1 - x0, z1 - z0) || 1, ux = (x1 - x0) / span, uz = (z1 - z0) / span;
    const south: [number, number, number][] = [];
    const [nx, nz] = [uz, -ux];
    for (const [x, z] of CHARLES_TOWER_SOUTH) {
      const y = this.deckAt(x, z) ?? this.deckAt(x + nx * 1.2, z + nz * 1.2) ?? paving.heights[Math.max(0, paving.heights.length - 1)] ?? 4.15;
      south.push([x, z, y]);
    }
    let started = false;
    for (let d = 11; d <= span + 0.01; d += 0.5) {
      const x = x0 + ux * d - nx * (CHARLES_HW - 0.25), z = z0 + uz * d - nz * (CHARLES_HW - 0.25);
      const y = this.deckAt(x0 + ux * d - nx * CHARLES_HW, z0 + uz * d - nz * CHARLES_HW);
      if (y === null) continue;
      const drop = y - terrain.heightAt(x0 + ux * d - nx * (CHARLES_HW + 0.6), z0 + uz * d - nz * (CHARLES_HW + 0.6));
      if (drop > 0.5) {
        if (!started) south.push([x - ux * 0.45, z - uz * 0.45, y]);
        south.push([x, z, y]);
        started = true;
      } else if (started) {
        south.push([x, z, y]);
        break;
      }
    }
    // Ostrý lom by pokos zdi odsunul dál než 0,4 m od osy.
    for (let i = south.length - 2; i >= 1; i--) chamferWallCorner(south, i);
    return sinkApproachFeet(terrain, feetAlong(terrain, densifyWall(south)));
  }

  /** Konec úseku, na který nic dalšího nenavazuje: za ním půlkruhový přesah nesmí držet postavu pod terénem. */
  private markFreeEnds(): void {
    const segs = new Set<DeckSeg>();
    for (const cell of this.grid.values()) for (const s of cell) segs.add(s);
    for (const s of segs) {
      if (s.floorAt) continue;
      const length = Math.hypot(s.bx - s.ax, s.bz - s.az);
      if (!length) continue;
      const ux = (s.bx - s.ax) / length, uz = (s.bz - s.az) / length;
      for (const [x, z, dx, dz] of [[s.ax, s.az, -ux, -uz], [s.bx, s.bz, ux, uz]]) {
        const near = this.segsAt(x, z);
        const joined = near.some((o) => {
          if (o === s) return false;
          const ox = o.bx - o.ax, oz = o.bz - o.az;
          const t = Math.max(0, Math.min(1, ((x - o.ax) * ox + (z - o.az) * oz) / (ox * ox + oz * oz || 1)));
          return Math.hypot(x - o.ax - ox * t, z - o.az - oz * t) < 1;
        });
        if (joined) continue;
        // I přesahy vnitřních krátkých úseků téže cesty dosáhnou za konec.
        const end = [x, z, dx, dz];
        for (const o of near) if (o.id === s.id) (o.freeEnds ??= []).push(end);
      }
    }
  }

  private addSeg(s: DeckSeg): void {
    const r = s.hw;
    const x0 = Math.floor((Math.min(s.ax, s.bx) - r - this.minX) / CELL), x1 = Math.floor((Math.max(s.ax, s.bx) + r - this.minX) / CELL);
    const z0 = Math.floor((Math.min(s.az, s.bz) - r - this.minZ) / CELL), z1 = Math.floor((Math.max(s.az, s.bz) + r - this.minZ) / CELL);
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
      const k = iz * this.nx + ix;
      let a = this.grid.get(k);
      if (!a) { a = []; this.grid.set(k, a); }
      a.push(s);
    }
  }

  /** Výška jízdního pásu bez chodníků. Šířka pochází ze stejné osy jako asfalt.
   * Za čelem desky nepokračuje půlkruh používaný pro přechod postavy. */
  roadwayAt(x: number, z: number, edge = 0.5): number | undefined {
    let best: number | undefined;
    for (const s of this.segsAt(x, z)) {
      if (s.way === undefined || s.way < 0) continue;
      const half = this.roadWidths[s.way] / 2 - edge;
      if (!(half > 0)) continue;
      const dx = s.bx - s.ax, dz = s.bz - s.az, length2 = dx * dx + dz * dz;
      const t = ((x - s.ax) * dx + (z - s.az) * dz) / length2;
      if (t < 0 || t > 1 || !length2 || (x - s.ax - dx * t) ** 2 + (z - s.az - dz * t) ** 2 >= half * half) continue;
      const h = s.id === 40706224 && s.floorAt ? s.floorAt(x, z) : s.ha + t * (s.hb - s.ha);
      if (h === null) continue;
      if (best === undefined || h > best) best = h;
    }
    return best;
  }

  railSoffitAt(x: number, z: number) {
    for (const s of this.segsAt(x,z)) {
      if (s.soffitAt) {
        const y = s.soffitAt(x,z);
        if (y !== null) return y;
      }
      if (s.depth !== undefined && s.floorAt) {
        const y = s.floorAt(x,z);
        if (y !== null) return y - s.depth;
      }
    }
  }

  /** může ve čtverci od (x, z) o straně `size` být nějaká mostovka? */
  deckNear(x: number, z: number, size: number): boolean {
    if (this.stefanik && x + size > 280 && x < 490 && z + size > -930 && z < -570) return true;
    // o buňku dál: `deckAt` počítá i s 30 cm za hranou desky
    for (let dz = -1; dz <= size + 1; dz += CELL / 2) for (let dx = -1; dx <= size + 1; dx += CELL / 2) if (this.segsAt(x + dx, z + dz).length) return true;
    return this.segsAt(x + size + 1, z + size + 1).length > 0;
  }

  segsAt(x: number, z: number): readonly DeckSeg[] {
    return this.grid.get(Math.floor((z - this.minZ) / CELL) * this.nx + Math.floor((x - this.minX) / CELL)) ?? NO_SEGS;
  }

  /** Deska patřící konkrétní silnici, včetně společných předmostí bez jednoho OSM ID. */
  roadDeckAt(x: number, z: number, id: number): number | null {
    for (const deck of [this.jiraskuvRoadDeck, this.cech]) {
      if (deck?.ids.has(id)) {
        const height = deck.deckAt(x, z);
        if (height !== null) return height;
      }
    }
    return this.deckAt(x, z, undefined, id);
  }

  /**
   * Výška desky mostu v bodě nebo null. Přednost mají úseky, nad jejichž délkou bod leží; konec úseku (půlkruh za
   * posledním vrcholem) jen tam, kde žádný takový není (vnější roh zalomení). Jinak by vodorovný úsek přebil svým
   * koncem začátek nájezdu a na nájezdu by vznikl schod.
   * Pro pohyb vybíráme jen dosažitelné desky. Vnější klín vnitřního zlomu pak smí překrýt
   * nižší patro. Bez stropu zůstává původní profil pro stavbu mostů a jejich vybavení.
   */
  deckAt(x: number, z: number, maxY?: number, id?: number, footY?: number, among?: readonly DeckSeg[], floor = -Infinity): number | null {
    const ceiling = maxY ?? Infinity;
    const upper = id === undefined || this.stefanik?.ids.has(id) ? this.stefanikDeckAt(x, z) : null;
    if (upper !== null && upper <= ceiling) return upper;
    const arr = among ?? this.segsAt(x, z);
    let best: number | null = null, cap: number | null = null, bend: number | null = null;
    let bestId: number | undefined, capId: number | undefined, bendId: number | undefined;
    let radlickaWalk: number | null = null;
    // Nejvyšší vyřazený přesah volného konce: nižší přesah, který dřív zakrýval, se tím nesmí odhalit.
    let dropped = -Infinity;
    for (const s of arr) {
      if (id !== undefined && s.id !== id) continue;
      if (s.floorAt) {
        const h = s.floorAt(x, z);
        if (h !== null && h <= ceiling && (best === null || h > best)) { best = h; bestId = s.id; }
        continue;
      }
      const dx = s.bx - s.ax, dz = s.bz - s.az;
      const l2 = dx * dx + dz * dz || 1;
      const raw = ((x - s.ax) * dx + (z - s.az) * dz) / l2;
      const eps = s.id === 1112129284 || s.id === 172909891 ? 0.05 : 0;
      if ((raw < -eps && s.clipStartCap) || (raw > 1 + eps && s.clipEndCap)) continue;
      const t = Math.max(0, Math.min(1, raw));
      const px = s.ax + dx * t, pz = s.az + dz * t;
      if (Math.hypot(x - px, z - pz) <= (s.supportHalfWidth ?? s.hw + 0.3)) {
        const along = s.slopedCaps ? mitredT(s, x, z, raw) : t;
        if (along === null) continue;
        const h = s.stairAt?.(x, z) ?? deckSurface(s, x, z, along);
        if (h > ceiling) continue;
        // Za volným koncem, kde je terén nebo ulice výš, desku nahradí zem.
        if (raw !== t && h < floor && s.freeEnds?.some(([ex, ez, ux, uz]) => (x - ex) * ux + (z - ez) * uz > 0)) {
          if (h > dropped) dropped = h;
          continue;
        }
        // Pod Plynojemem se šířka vozovky 24731712 překrývá se souběžnou
        // lávkou. Při chůzi po ní zachovej její povrch i v místě souběhu.
        if (footY !== undefined && this.plynojemWalk >= 0 && s.way === this.plynojemWalk && raw === t && Math.abs(h - footY) <= 0.1) return h;
        // Obě pěší lávky u Radlické místy vedou pod okrajem desky 31734220.
        // Zachovej nižší desku chodci, který už je na ní.
        if ((s.id === 135179754 || s.id === 382543672) && raw === t && footY !== undefined && Math.abs(h - footY) <= 0.1) radlickaWalk = h;
        if (raw === t) { if (best === null || h > best) { best = h; bestId = s.id; } }
        else {
          if (cap === null || h > cap) { cap = h; capId = s.id; }
          if (maxY === undefined) continue;
          if ((raw < 0 && s.coverPrev) || (raw > 1 && s.coverNext)
            || (raw < 0 && s.joinPrevUx !== undefined && (x - s.ax) * s.joinPrevUx + (z - s.az) * s.joinPrevUz! > 0)) {
            if (bend === null || h > bend) { bend = h; bendId = s.id; }
          } else if (raw > 1 && s.joinNextUx !== undefined && (x - s.bx) * s.joinNextUx + (z - s.bz) * s.joinNextUz! < 0) {
            if (bend === null || h > bend) { bend = h; bendId = s.id; }
          }
        }
      }
    }
    const corner = best !== null && bend !== null && bend > best + 1.2;
    const selected = corner ? bend : best ?? cap;
    const selectedId = corner ? bendId : best !== null ? bestId : capId;
    if (radlickaWalk !== null && selected !== null && selectedId === 31734220 && radlickaWalk < selected) return radlickaWalk;
    return best === null && selected !== null && selected < dropped ? null : selected;
  }
}

/** bod na lomené čáře ve vzdálenosti s od začátku, jednotkový směr úseku a výška desky */
function lineAt(p: ArrayLike<number>, cum: number[], heights: number[], s: number): { x: number; z: number; ax: number; az: number; y: number } {
  const n = cum.length;
  let i = 0;
  while (i < n - 2 && cum[i + 1] < s) i++;
  const len = cum[i + 1] - cum[i] || 1, t = Math.max(0, Math.min(1, (s - cum[i]) / len));
  const dx = p[i * 2 + 2] - p[i * 2], dz = p[i * 2 + 3] - p[i * 2 + 1], l = Math.hypot(dx, dz) || 1;
  return { x: p[i * 2] + dx * t, z: p[i * 2 + 1] + dz * t, ax: dx / l, az: dz / l, y: heights[i] + (heights[i + 1] - heights[i]) * t };
}

/** pás čtyřúhelníků mezi řadami bodů a a b; trojúhelníky natočené k normálám `nrm` (lícem ven) */
export function strip(a: number[][], b: number[][], nrm: number[][]): THREE.BufferGeometry {
  const pos = new Float32Array(a.length * 6), nor = new Float32Array(a.length * 6), idx: number[] = [];
  for (let i = 0; i < a.length; i++) {
    const o = i * 6, p = a[i], q = b[i], n = nrm[i];
    pos[o] = p[0]; pos[o + 1] = p[1]; pos[o + 2] = p[2]; pos[o + 3] = q[0]; pos[o + 4] = q[1]; pos[o + 5] = q[2];
    nor[o] = nor[o + 3] = n[0]; nor[o + 1] = nor[o + 4] = n[1]; nor[o + 2] = nor[o + 5] = n[2];
  }
  for (let i = 0; i + 1 < a.length; i++) {
    const a0 = i * 2, b0 = i * 2 + 1, a1 = i * 2 + 2, b1 = i * 2 + 3;
    // Orientace z přesných souřadnic (ne ze zaokrouhlených v `pos`).
    const p = a[i], q = b[i], r = a[i + 1], n = nrm[i];
    const vx = q[0] - p[0], vy = q[1] - p[1], vz = q[2] - p[2], cx = r[0] - p[0], cy = r[1] - p[1], cz = r[2] - p[2];
    const flip = (vy * cz - vz * cy) * n[0] + (vz * cx - vx * cz) * n[1] + (vx * cy - vy * cx) * n[2] < 0;
    if (flip) idx.push(a0, a1, b0, b0, a1, b1); else idx.push(a0, b0, a1, b0, b1, a1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** poloviční šířka Karlova mostu (10 m mezi vnějšími líci parapetů) */
const CHARLES_HW = 5;
const CHARLES_PAVING = new THREE.Color('#a39b90');
/** poloviční šířka mezery v parapetu nad schodištěm na Kampu */
const CHARLES_GAP = 1.4;

/** půdorys pilíře Karlova mostu (6,4 m podél osy, napříč): ve vodě s břitovými zhlavími 4,5 m přes desku, na souši (Kampa) obdélník v líci mostu */
function cutwaterShape(hw: number, water: boolean, start = -PIER_HALF, end = PIER_HALF): [number, number][] {
  const u = PIER_HALF;
  if (!water) return [[start, -hw], [end, -hw], [end, hw], [start, hw]];
  const v = hw + 1.2, nose = hw + 4.5;
  return [[-u, -v], [0, -nose], [u, -v], [u, v], [0, nose], [-u, v]];
}

/** dřevěný ledolam před zhlavím: vyšší a nižší konec od břitu proti proudu, výška nad hladinou a ponor (odhad z fotografie) */
export const ICE = { high: 2.4, low: 8.8, up: 1.75, down: 0.35 } as const;

/** Půdorys ledolamu do šířky klád (osa a normála pilíře jako u `iceGuard`), rohy dokola pro kolize lodí. */
export function iceOutline(x: number, z: number, ax: number, az: number, hw: number): [number, number][] {
  const side = ax >= 0 ? 1 : -1;
  return ([[-2.05, ICE.high], [2.05, ICE.high], [0.9, ICE.low], [-0.9, ICE.low]] as const).map(([u, v]) => {
    const n = side * (hw + 4.5 + v);
    return [x + u * ax - n * az, z + u * az + n * ax];
  });
}
/** ledolam běžného mostu: pět klád sbíhajících se proti proudu (na jih) */
export function iceGuard(x: number, z: number, ax: number, az: number, hw: number, water: number): THREE.BufferGeometry[] {
  const side = ax >= 0 ? 1 : -1, nose = hw + 4.5, at = (a: number, o: number, y: number) => new THREE.Vector3(x + a * ax - o * side * az, water + y, z + a * az + o * side * ax);
  return [-2, -1, 0, 1, 2].map((k) => {
    const a = at(k * 0.92, nose + ICE.high, ICE.up), b = at(k * 0.36, nose + ICE.low - Math.abs(k) * 0.25, -ICE.down), d = b.clone().sub(a);
    return new THREE.BoxGeometry(0.4, 0.4, d.length()).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.clone().normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  });
}

/**
 * Barvy běžného Karlova mostu; podle nich mu shader dávky dokreslí řady kvádrů, klenáky a krytinu zhlaví (stejný počet
 * trojúhelníků i vykreslení). Zdivo se od kamene ostatních mostů liší jen o odstín, aby ho shader poznal.
 */
const NEGRELLI_STONE = new THREE.Color('#a69d8d');
const ROKYTKA_CONCRETE = new THREE.Color('#8f8c86');
const CHARLES_STONE = { wall: new THREE.Color('#70665a'), roof: new THREE.Color('#3d382f'), vault: new THREE.Color('#bcae98') };
/** nášlapy schodů na Kampu: stejný kámen jako dosud, kresbu kvádrů dostanou jen svislé líce */
const KAMPA_STAIR_TOP = new THREE.Color('#6e655a');
/** klenáky: červená 0,9 a zelená 0,14 = klíč vzoru, modrá = pořadí klenáku / 128 */
const CHARLES_RING = 0.14;
/** celé geometrii dá jednu vlastní barvu vrcholů */
const tinted = (g: THREE.BufferGeometry, c: THREE.Color): THREE.BufferGeometry => {
  const col = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < col.length; i += 3) col.set([c.r, c.g, c.b], i);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.userData.ownColor = true;
  return g;
};
/** deska Karlova mostu: nahoře dlažba, na čelech stejné zdivo jako pod nimi (jinak vypadají jako betonový překlad) */
const stoneSides = (g: THREE.BufferGeometry, top: THREE.Color): THREE.BufferGeometry => {
  const n = g.attributes.normal, w = CHARLES_STONE.wall; tinted(g, top);
  for (let i = 0; i < n.count; i++) if (Math.abs(n.getY(i)) < 0.3) g.attributes.color.setXYZ(i, w.r, w.g, w.b);
  return g;
};
/** schody na Kampu: svislé líce jako zdivo mostu, vodorovné plochy podle `top`; shader kreslí řady podle světové výšky */
const kampaMasonry = (g: THREE.BufferGeometry, top: THREE.Color): THREE.BufferGeometry => stoneSides(g, top);
/** nástup nesmí přesáhnout líc mostovky: hnědá deska by se jinak roztřepila v dlažbě mostu */
function clipKampaLanding(g: THREE.BufferGeometry, body: Bridges['charlesBody']): void {
  if (!body) return;
  const deck = { pts: body.p, heights: body.heights, hw: body.hw };
  const pos = g.getAttribute('position');
  let clipped = false;
  for (let i = 0; i < pos.count; i++) {
    const hit = nearestOnDeck([deck], pos.getX(i), pos.getZ(i));
    if (!hit || hit.dist >= deck.hw - 1e-4) continue;
    const dx = pos.getX(i) - hit.px, dz = pos.getZ(i) - hit.pz, d = Math.hypot(dx, dz) || 1;
    pos.setXYZ(i, hit.px + dx / d * deck.hw, pos.getY(i), hit.pz + dz / d * deck.hw);
    clipped = true;
  }
  if (clipped) g.computeVertexNormals();
}
/** okap krytu zhlaví: v polovině výšky mezi hladinou a mostovkou */
const headTop = (water: number, deck: number): number => water + (deck - water) * 0.5;
/**
 * Říční pilíř běžného mostu: břitová zhlaví do poloviny výšky s jehlancovým krytem a nad nimi opěrák se zkosenými
 * nárožími pod sochy. Rozměry jsou stejné jako v podrobném modelu (ultra/landmarks/bridge.ts).
 */
export function pierHeads(x: number, z: number, ax: number, az: number, hw: number, bot: number, water: number, deck: number): THREE.BufferGeometry[] {
  const cap = headTop(water, deck), d = hw + 2, b = 1.95, u = PIER_HALF, plan = cutwaterShape(hw, true), out: THREE.BufferGeometry[] = [
    prism(plan, x, z, ax, az, bot, cap), prism([[-u, -hw], [-b, -d], [b, -d], [u, -hw], [u, hw], [b, d], [-b, d], [-u, hw]], x, z, ax, az, cap - 0.1, deck - 1.2),
  ];
  const at = ([a, o]: [number, number], y: number) => [x + a * ax + o * az, y, z + a * az - o * ax], pos: number[] = [];
  for (const side of [-1, 1]) {
    // okap s přesahem 12 cm: boky a břit zhlaví, vrchol u líce opěráku
    const e = ([[-u, hw], [-u, hw + 1.2], [0, hw + 4.5], [u, hw + 1.2], [u, hw]] as [number, number][]).map(([a, o]): [number, number] => [a * 1.03, side * (o + 0.12)]), top = at([0, side * d], cap + 2.35);
    for (let i = 0; i < 4; i++) pos.push(...(side > 0 ? [at(e[i], cap), top, at(e[i + 1], cap)] : [at(e[i], cap), at(e[i + 1], cap), top]).flat());
  }
  const roof = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); roof.computeVertexNormals();
  roof.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); out.push(tinted(roof, CHARLES_STONE.roof));
  return out;
}

/** Příčné vzorky nájezdu po půl metru, od −CHARLES_HW do +CHARLES_HW. */
const CHARLES_CROSS = 0.5;
function charlesOffsets(): number[] {
  const out: number[] = [];
  for (let o = -CHARLES_HW; o <= CHARLES_HW + 1e-6; o += CHARLES_CROSS) out.push(o);
  return out;
}

/** Normála pásu dlažby, stejná jako u `deckRibbon`: kladné odsazení je (uz, −ux). */
function bankNormal(p: ArrayLike<number>, i: number, n: number): [number, number] {
  const dir = (a: number, b: number) => { const dx = p[b * 2] - p[a * 2], dz = p[b * 2 + 1] - p[a * 2 + 1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
  const u = i ? dir(i - 1, i) : dir(0, 1), v = i < n - 1 ? dir(i, i + 1) : u;
  const k = 1 / Math.max(0.67, (1 + u[0] * v[0] + u[1] * v[1]) / 2);
  return [(u[1] + v[1]) / 2 * k, -(u[0] + v[0]) / 2 * k];
}

function crossHeight(cross: readonly number[], o: number): number {
  const offs = charlesOffsets(), t = (o - offs[0]) / CHARLES_CROSS;
  const i = Math.max(0, Math.min(offs.length - 2, Math.floor(t))), f = Math.max(0, Math.min(1, t - i));
  return cross[i] + (cross[i + 1] - cross[i]) * f;
}

/** Obdélník nájezdu u věže včetně sondy standAt 0,7 m. */
function charlesApproachBox(paving: CharlesPaving): [number, number, number, number] {
  const from = paving.body![1], n = paving.heights.length;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = from; i < n; i++) {
    const [nx, nz] = bankNormal(paving.p, i, n);
    const no = paving.north?.[i] ?? CHARLES_HW, so = paving.south?.[i] ?? -CHARLES_HW;
    for (const o of [no, so]) {
      const x = paving.p[i * 2] + nx * o, z = paving.p[i * 2 + 1] + nz * o;
      minX = Math.min(minX, x); minZ = Math.min(minZ, z); maxX = Math.max(maxX, x); maxZ = Math.max(maxZ, z);
    }
  }
  return [minX - 1, minZ - 1, maxX + 1, maxZ + 1];
}

/** Výška nájezdu u věže: jen úseky za tělem mostu a jen v jejich podélném rozsahu. */
function charlesApproachBankAt(paving: CharlesPaving, x: number, z: number): number | null {
  const cross = paving.cross;
  if (!cross || !paving.body) return null;
  const from = paving.body[1];
  let best = { d: Infinity, i: 0, t: 0, o: 0, raw: 0 };
  for (let i = from; i < paving.heights.length - 1; i++) {
    const ax = paving.p[i * 2], az = paving.p[i * 2 + 1], bx = paving.p[i * 2 + 2], bz = paving.p[i * 2 + 3];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, raw = ((x - ax) * dx + (z - az) * dz) / l2;
    if (raw < -0.02 || raw > 1.02) continue;
    const t = Math.max(0, Math.min(1, raw)), px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
    if (d < best.d) best = { d, i, t, o: ((x - px) * dz - (z - pz) * dx) / Math.sqrt(l2), raw };
  }
  if (best.d === Infinity) return null;
  const north = paving.north ? paving.north[best.i] + (paving.north[best.i + 1] - paving.north[best.i]) * best.t : CHARLES_HW;
  const south = paving.south ? paving.south[best.i] + (paving.south[best.i + 1] - paving.south[best.i]) * best.t : -CHARLES_HW;
  if (best.o >= 0 ? best.d > north + 0.02 : best.d > -south + 0.05) return null;
  if (best.o > CHARLES_HW) return crossHeight(cross[best.i], CHARLES_HW) + (crossHeight(cross[best.i + 1], CHARLES_HW) - crossHeight(cross[best.i], CHARLES_HW)) * best.t;
  if (best.o < -CHARLES_HW) return crossHeight(cross[best.i], -CHARLES_HW) + (crossHeight(cross[best.i + 1], -CHARLES_HW) - crossHeight(cross[best.i], -CHARLES_HW)) * best.t;
  return crossTri(cross[best.i], cross[best.i + 1], best.t, best.o);
}

/** Výška nájezdu v bodě, nebo null mimo dlažbu. */
function charlesBankAt(paving: CharlesPaving, x: number, z: number): number | null {
  const cross = paving.cross;
  if (!cross) return null;
  let best = { d: Infinity, i: 0, t: 0, o: 0 };
  for (let i = 0; i < paving.heights.length - 1; i++) {
    const ax = paving.p[i * 2], az = paving.p[i * 2 + 1], bx = paving.p[i * 2 + 2], bz = paving.p[i * 2 + 3];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, raw = ((x - ax) * dx + (z - az) * dz) / l2;
    const t = Math.max(0, Math.min(1, raw)), px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
    if (d < best.d) best = { d, i, t, o: ((x - px) * dz - (z - pz) * dx) / Math.sqrt(l2) };
  }
  const north = paving.north ? paving.north[best.i] + (paving.north[best.i + 1] - paving.north[best.i]) * best.t : CHARLES_HW;
  const south = paving.south ? paving.south[best.i] + (paving.south[best.i + 1] - paving.south[best.i]) * best.t : -CHARLES_HW;
  if (best.o >= 0 ? best.d > north + 0.02 : best.d > -south + 0.05) return null;
  if (best.o > CHARLES_HW) return crossHeight(cross[best.i], CHARLES_HW) + (crossHeight(cross[best.i + 1], CHARLES_HW) - crossHeight(cross[best.i], CHARLES_HW)) * best.t;
  if (best.o < -CHARLES_HW) return crossHeight(cross[best.i], -CHARLES_HW) + (crossHeight(cross[best.i + 1], -CHARLES_HW) - crossHeight(cross[best.i], -CHARLES_HW)) * best.t;
  return crossTri(cross[best.i], cross[best.i + 1], best.t, best.o);
}

/** Výška na stejném trojúhelníku jako `bankRibbon`: úhlopříčka z (i, j) do (i+1, j+1). */
function crossTri(a: readonly number[], b: readonly number[], t: number, o: number): number {
  const offs = charlesOffsets(), u = (o - offs[0]) / CHARLES_CROSS;
  const j = Math.max(0, Math.min(offs.length - 2, Math.floor(u))), f = Math.max(0, Math.min(1, u - j));
  const h00 = a[j], h10 = b[j], h11 = b[j + 1], h01 = a[j + 1];
  return t >= f ? h00 + t * (h10 - h00) + f * (h11 - h10) : h00 + f * (h01 - h00) + t * (h11 - h01);
}

/** Vzdálená dlažba nájezdu: stejný jižní okraj jako nablízku, bez hustého příčného profilu. */
export function charlesFarRibbon(p: number[], heights: number[], thick: number, north?: number[], south?: number[], skipStartCap = false, join?: [number, number]): THREE.BufferGeometry {
  const n = heights.length, pos: number[] = [], idx: number[] = [];
  const rows = Array.from({ length: n }, (_, i) => {
    const [nx, nz] = i === 0 && join ? join : bankNormal(p, i, n), no = north?.[i] ?? CHARLES_HW, so = south?.[i] ?? -CHARLES_HW;
    const x = p[i * 2], z = p[i * 2 + 1], y = heights[i];
    return [[x + nx * no, y, z + nz * no], [x + nx * so, y, z + nz * so], [x + nx * so, y - thick, z + nz * so], [x + nx * no, y - thick, z + nz * no]];
  });
  const face = (a: number[], b: number[], c: number[], d: number[]) => { const i = pos.length / 3; pos.push(...a, ...b, ...c, ...d); idx.push(i, i + 2, i + 1, i, i + 3, i + 2); };
  for (let i = 1; i < n; i++) for (let k = 0; k < 4; k++) face(rows[i - 1][k], rows[i][k], rows[i][(k + 1) % 4], rows[i - 1][(k + 1) % 4]);
  if (!skipStartCap) face(rows[0][0], rows[0][1], rows[0][2], rows[0][3]);
  face(rows[n - 1][3], rows[n - 1][2], rows[n - 1][1], rows[n - 1][0]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Pás dlažby s příčným sklonem: horní plocha, boky a čela. Sdílené vrcholy, aby se vešly do dávky mostů. */
function bankRibbon(p: number[], cross: number[][], thick: number, southWall?: [number, number, number, number][], north?: number[], south?: number[], skipStartCap = false, join?: [number, number]): THREE.BufferGeometry {
  const n = cross.length, offs = charlesOffsets(), m = offs.length, pos: number[] = [], idx: number[] = [];
  const top = (i: number, j: number) => i * m + j, bot = (i: number, j: number) => n * m + i * m + j;
  const southO = (i: number) => south ? south[i] : offs[0];
  const offAt = (i: number, j: number) => j === 0 ? southO(i) : Math.max(offs[j], southO(i));
  for (const drop of [0, thick]) for (let i = 0; i < n; i++) {
    const [nx, nz] = i === 0 && join ? join : bankNormal(p, i, n), x = p[i * 2], z = p[i * 2 + 1];
    for (let j = 0; j < m; j++) {
      const o = offAt(i, j), y = j === 0 || o !== offs[j] ? crossHeight(cross[i], o) : cross[i][j];
      pos.push(x + nx * o, y - drop, z + nz * o);
    }
  }
  const quad = (a: number, b: number, c: number, d: number) => idx.push(a, b, c, a, c, d);
  const extra = (x: number, y: number, z: number) => { const i = pos.length / 3; pos.push(x, y, z); return i; };
  for (let i = 1; i < n; i++) for (let j = 1; j < m; j++) {
    if (offAt(i, j) - offAt(i, j - 1) < 1e-4 && offAt(i - 1, j) - offAt(i - 1, j - 1) < 1e-4) continue;
    quad(top(i - 1, j - 1), top(i, j - 1), top(i, j), top(i - 1, j));
  }
  for (let i = 1; i < n; i++) for (let j = 1; j < m; j++) {
    if (offAt(i, j) - offAt(i, j - 1) < 1e-4 && offAt(i - 1, j) - offAt(i - 1, j - 1) < 1e-4) continue;
    quad(bot(i - 1, j), bot(i, j), bot(i, j - 1), bot(i - 1, j - 1));
  }
  const southAt = (i: number): [number, number] => {
    const [nx, nz] = i === 0 && join ? join : bankNormal(p, i, n), o = southO(i);
    return [p[i * 2] + nx * o, p[i * 2 + 1] + nz * o];
  };
  for (let i = 1; i < n; i++) {
    if (!southWall) quad(top(i - 1, 0), bot(i - 1, 0), bot(i, 0), top(i, 0));
    else {
      const [ax, az] = southAt(i - 1), [bx, bz] = southAt(i);
      const cuts = uncoveredCuts((t) => [ax + (bx - ax) * t, az + (bz - az) * t], (x, z) => wallSpanCovers(x, z, southWall, 0.4));
      for (const [t0, t1] of cuts) {
        if (t0 <= 1e-6 && t1 >= 1 - 1e-6) { quad(top(i - 1, 0), bot(i - 1, 0), bot(i, 0), top(i, 0)); continue; }
        const y0 = crossHeight(cross[i - 1], southO(i - 1)), y1 = crossHeight(cross[i], southO(i));
        const a = extra(ax + (bx - ax) * t0, y0 + (y1 - y0) * t0, az + (bz - az) * t0);
        const b = extra(ax + (bx - ax) * t0, y0 + (y1 - y0) * t0 - thick, az + (bz - az) * t0);
        const c = extra(ax + (bx - ax) * t1, y0 + (y1 - y0) * t1 - thick, az + (bz - az) * t1);
        const d = extra(ax + (bx - ax) * t1, y0 + (y1 - y0) * t1, az + (bz - az) * t1);
        quad(a, b, c, d);
      }
    }
    if (!(north && (north[i] > CHARLES_HW + 0.02 || north[i - 1] > CHARLES_HW + 0.02))) quad(top(i, m - 1), bot(i, m - 1), bot(i - 1, m - 1), top(i - 1, m - 1));
  }
  for (let j = 1; j < m; j++) {
    if (!skipStartCap && offAt(0, j) - offAt(0, j - 1) >= 1e-4) quad(top(0, j), bot(0, j), bot(0, j - 1), top(0, j - 1));
    if (offAt(n - 1, j) - offAt(n - 1, j - 1) >= 1e-4) quad(top(n - 1, j - 1), bot(n - 1, j - 1), bot(n - 1, j), top(n - 1, j));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Prodlouží staroměstský konec Karlova mostu průjezdem věže na náměstí.
 * Mostovka zůstane v úrovni desky, dokud terén nedosáhne cesty v celé šířce.
 * Pokles k náměstí se rozloží na osm metrů a před 26. metrem klesne jen k 4,02 m.
 * Levý okraj leží na kresleném terénu. Poslední půlmetr naváže na výšku chůze. Malostranský konec se nemění.
 */
function extendCharlesBanks(chain: { p: number[]; heights: number[] }, terrain: Terrain): CharlesPaving {
  let p = chain.p.slice(), heights = chain.heights.slice(), grewStart = false, grewEnd = false, extraStart = 0, extraEnd = 0;
  const grow = (atStart: boolean) => {
    const n = heights.length, e = atStart ? 0 : n - 1, f = atStart ? 1 : n - 2;
    const dx = p[e * 2] - p[f * 2], dz = p[e * 2 + 1] - p[f * 2 + 1], len = Math.hypot(dx, dz) || 1;
    const ux = dx / len, uz = dz / len, deck = heights[e];
    // Malostranské čelo je jen o 33 cm nad břehem; díra s vodou je u Starého Města, kde břeh klesá o metry.
    if (terrain.heightAt(p[e * 2], p[e * 2 + 1]) >= deck - 0.5) return;
    const extraP: number[] = [];
    const [nx, nz] = [uz, -ux];
    let walk = -1;
    for (let d = 0.5; d <= 32; d += 0.5) {
      const x = p[e * 2] + ux * d, z = p[e * 2 + 1] + uz * d;
      extraP.push(x, z);
      // Konec až chůze v celé šířce dosáhne cesty; kreslený terén je tam už dřív, ale heightAt na pravém okraji ještě klesá.
      let walked = true;
      for (let o = -CHARLES_HW; o <= CHARLES_HW + 1e-6; o += 0.5) if (terrain.heightAt(x + nx * o, z + nz * o) < deck - 0.2) walked = false;
      if (walk < 0 && walked) walk = d;
      if (walk >= 0 && d >= walk + 0.5) break;
    }
    if (!extraP.length) return;
    if (atStart) { grewStart = true; extraStart = extraP.length / 2; } else { grewEnd = true; extraEnd = extraP.length / 2; }
    const extraH = Array.from({ length: extraP.length / 2 }, () => deck);
    if (atStart) {
      const rp: number[] = [], rh: number[] = [];
      for (let i = extraH.length - 1; i >= 0; i--) { rp.push(extraP[i * 2], extraP[i * 2 + 1]); rh.push(extraH[i]); }
      p = [...rp, ...p]; heights = [...rh, ...heights];
    } else { p.push(...extraP); heights.push(...extraH); }
  };
  grow(true); grow(false);
  if (!grewStart && !grewEnd) return { p, heights };
  const n = heights.length, offs = charlesOffsets();
  const cross = heights.map((h) => offs.map(() => h));
  const end = grewEnd || !grewStart ? n - 1 : 0;
  const step = end === 0 ? 1 : -1;
  const drawnAt = (x: number, z: number) => terrain.drawnHeightAt?.(x, z) ?? terrain.heightAt(x, z);
  const deck = heights[end + step * extraEnd] ?? heights[end];
  const hold = 4.02, drop = 8, span = extraEnd * 0.5, rise = 0.03;
  const rows: number[][] = [];
  // Průchod věží zůstane v úrovni desky. Pokles k 4,02 m skončí kolem 26. metru, do prolákliny vpravo dlažba neklesá.
  for (let k = 0; k <= extraEnd; k++) {
    const i = end + step * (extraEnd - k);
    const along = k * 0.5, remain = span - along;
    let profile = deck;
    if (along > span - drop) profile = deck + (hold - deck) * Math.min(1, (along - (span - drop)) / (drop - 0.5));
    const [nx, nz] = bankNormal(p, i, n), x = p[i * 2], z = p[i * 2 + 1];
    rows.push(offs.map((o) => {
      const drawn = drawnAt(x + nx * o, z + nz * o), walked = terrain.heightAt(x + nx * o, z + nz * o);
      if (remain <= 0) return walked;
      let y = Math.max(profile, drawn);
      if (along >= 26 && walked >= hold - 0.03) y = Math.max(y, walked);
      return y;
    }));
  }
  for (let k = rows.length - 2; k >= 0; k--) for (let j = 0; j < offs.length; j++) {
    rows[k][j] = Math.max(rows[k + 1][j] - rise, Math.min(rows[k + 1][j] + rise, rows[k][j]));
  }
  for (let k = 1; k < rows.length; k++) for (let j = 0; j < offs.length; j++) {
    rows[k][j] = Math.max(rows[k - 1][j] - rise, Math.min(rows[k - 1][j] + rise, rows[k][j]));
  }
  rows[rows.length - 1] = offs.map((o) => {
    const i = end, [nx, nz] = bankNormal(p, i, n);
    return terrain.heightAt(p[i * 2] + nx * o, p[i * 2 + 1] + nz * o);
  });
  for (let k = 0; k <= extraEnd; k++) {
    const i = end + step * (extraEnd - k);
    if (i < 0 || i >= n) continue;
    cross[i] = rows[k];
    heights[i] = crossHeight(cross[i], 0);
  }
  return { p, heights, cross, body: [extraStart, n - 1 - extraEnd] };
}

/** OSM zdi nájezdu v místních metrech, včetně úsečky přes mezeru pro líc dlažby. */
function charlesApproachWallLines(): { runs: [number, number][][]; gate: [[number, number], [number, number]]; paving: [number, number][] } {
  const runs = CHARLES_APPROACH_WALLS.map((w) => w.nodes.map(([lat, lon]) => toLocal(lat, lon)));
  const a = runs[0][runs[0].length - 1], b = runs[1][0];
  return { runs, gate: [a, b], paving: [...runs[0], b, ...runs[1].slice(1)] };
}

function hitRay(ax: number, az: number, dx: number, dz: number, line: [number, number][]): number | null {
  let best: number | null = null;
  for (let i = 0; i + 1 < line.length; i++) {
    const [x1, z1] = line[i], [x2, z2] = line[i + 1], ex = x2 - x1, ez = z2 - z1;
    const den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((x1 - ax) * ez - (z1 - az) * ex) / den, u = ((x1 - ax) * dz - (z1 - az) * dx) / den;
    if (t > 0.2 && u >= -0.02 && u <= 1.02 && (best === null || t < best)) best = t;
  }
  return best;
}

/** Jižní okraj dlažby u paty věže končí u vnitřního líce zdi, jinde zůstane −5 m. */
function fitCharlesApproachSouth(paving: CharlesPaving, chain: { p: number[] }, wall: [number, number, number, number][]): void {
  const n = paving.heights.length, last = chain.p.length / 2 - 1;
  const ex = chain.p[last * 2], ez = chain.p[last * 2 + 1];
  const ix = chain.p[(last - 1) * 2], iz = chain.p[(last - 1) * 2 + 1], span = Math.hypot(ex - ix, ez - iz) || 1;
  const ux = (ex - ix) / span, uz = (ez - iz) / span;
  const line = wall.map(([x, z]) => [x, z] as [number, number]);
  paving.south = Array.from({ length: n }, (_, i) => {
    const x = paving.p[i * 2], z = paving.p[i * 2 + 1];
    // Tělo mostu před věží ještě sahá k −5 m; ořez začne až u jižní paty.
    if ((x - ex) * ux + (z - ez) * uz < -8) return -CHARLES_HW;
    const [nx, nz] = bankNormal(paving.p, i, n);
    const hit = hitRay(x, z, -nx, -nz, line);
    return hit === null ? -CHARLES_HW : -Math.max(0.5, hit - 0.25);
  });
}

/** Severní okraj dlažby nájezdu sahá k vnitřnímu líci zdi OSM, jinde zůstane ±5 m. */
function fitCharlesApproachNorth(paving: CharlesPaving, chain: { p: number[] }): void {
  const n = paving.heights.length, last = chain.p.length / 2 - 1;
  const ex = chain.p[last * 2], ez = chain.p[last * 2 + 1];
  const ix = chain.p[(last - 1) * 2], iz = chain.p[(last - 1) * 2 + 1], span = Math.hypot(ex - ix, ez - iz) || 1;
  const ux = (ex - ix) / span, uz = (ez - iz) / span;
  const { paving: wall } = charlesApproachWallLines();
  paving.north = Array.from({ length: n }, (_, i) => {
    const x = paving.p[i * 2], z = paving.p[i * 2 + 1];
    if ((x - ex) * ux + (z - ez) * uz < 0.05) return CHARLES_HW;
    const [nx, nz] = bankNormal(paving.p, i, n);
    const hit = hitRay(x, z, nx, nz, wall);
    return hit === null ? CHARLES_HW : Math.max(CHARLES_HW, hit - 0.25);
  });
}

/** Bod leží u lomené čáry zdi, do `tol` metrů od osy; za začátkem a koncem zdi už nekryje. */
function wallSpanCovers(x: number, z: number, pts: readonly (readonly number[])[], tol: number): boolean {
  for (let i = 0; i + 1 < pts.length; i++) {
    const ax = pts[i][0], az = pts[i][1], bx = pts[i + 1][0], bz = pts[i + 1][1];
    const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz || 1;
    const raw = ((x - ax) * dx + (z - az) * dz) / len2;
    if (i === 0 && raw < 0) continue;
    if (i + 2 === pts.length && raw > 1) continue;
    const t = Math.max(0, Math.min(1, raw));
    if (Math.hypot(x - ax - dx * t, z - az - dz * t) <= tol) return true;
  }
  return false;
}

/** Úseky hrany, které zeď nekryje celé; díl před začátkem a za koncem zůstane. */
function uncoveredCuts(at: (t: number) => [number, number], covers: (x: number, z: number) => boolean): [number, number][] {
  const n = 16, flag = Array.from({ length: n + 1 }, (_, k) => { const [x, z] = at(k / n); return covers(x, z); });
  const cross = (a: number, b: number, covered: boolean) => {
    for (let k = 0; k < 16; k++) {
      const m = (a + b) / 2, [x, z] = at(m);
      if (covers(x, z) === covered) b = m; else a = m;
    }
    return (a + b) / 2;
  };
  const cuts: [number, number][] = [];
  let start = flag[0] ? null : 0;
  for (let k = 1; k <= n; k++) {
    if (flag[k] === flag[k - 1]) continue;
    const t = cross((k - 1) / n, k / n, flag[k]);
    if (flag[k]) { if (start !== null) cuts.push([start, t]); start = null; }
    else start = t;
  }
  if (start !== null) cuts.push([start, 1]);
  return cuts.filter(([a, b]) => b - a > 1e-4);
}

/** Severní líc dlažby kryje zeď; v mezeře branky zůstane bok vidět. */
function northWallCovers(x: number, z: number): boolean {
  const { runs } = charlesApproachWallLines();
  return runs.some((run) => wallSpanCovers(x, z, run, 0.45));
}

/** Pás dlažby od +5 m k vnitřnímu líci severní zdi. */
function bankNorthStrip(paving: CharlesPaving, thick: number): THREE.BufferGeometry {
  const n = paving.heights.length, north = paving.north!, cross = paving.cross!, pos: number[] = [], idx: number[] = [];
  const at = (i: number, o: number, drop: number) => {
    const [nx, nz] = bankNormal(paving.p, i, n);
    const y = o <= CHARLES_HW ? crossHeight(cross[i], o) : crossHeight(cross[i], CHARLES_HW);
    return [paving.p[i * 2] + nx * o, y - drop, paving.p[i * 2 + 1] + nz * o] as const;
  };
  for (const drop of [0, thick]) for (let i = 0; i < n; i++) {
    pos.push(...at(i, CHARLES_HW, drop), ...at(i, north[i], drop));
  }
  const quad = (a: number, b: number, c: number, d: number) => idx.push(a, b, c, a, c, d);
  const extra = (p: readonly [number, number, number]) => { const i = pos.length / 3; pos.push(p[0], p[1], p[2]); return i; };
  const top = (i: number, k: number) => i * 2 + k, bot = (i: number, k: number) => n * 2 + i * 2 + k;
  for (let i = 1; i < n; i++) {
    if (north[i] <= CHARLES_HW + 0.02 && north[i - 1] <= CHARLES_HW + 0.02) continue;
    quad(top(i - 1, 0), top(i, 0), top(i, 1), top(i - 1, 1));
    quad(bot(i - 1, 1), bot(i, 1), bot(i, 0), bot(i - 1, 0));
    const a0 = at(i - 1, north[i - 1], 0), a1 = at(i, north[i], 0);
    const cuts = uncoveredCuts((t) => [a0[0] + (a1[0] - a0[0]) * t, a0[2] + (a1[2] - a0[2]) * t], northWallCovers);
    for (const [t0, t1] of cuts) {
      if (t0 <= 1e-6 && t1 >= 1 - 1e-6) { quad(top(i, 1), bot(i, 1), bot(i - 1, 1), top(i - 1, 1)); continue; }
      const lerp = (t: number, drop: number) => {
        const p0 = at(i - 1, north[i - 1], drop), p1 = at(i, north[i], drop);
        return [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, p0[2] + (p1[2] - p0[2]) * t] as [number, number, number];
      };
      quad(extra(lerp(t1, 0)), extra(lerp(t1, thick)), extra(lerp(t0, thick)), extra(lerp(t0, 0)));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function wallSeg(a: readonly number[], b: readonly number[]): DeckSeg {
  return { ax: a[0], az: a[1], bx: b[0], bz: b[1], ha: a[2], hb: b[2], hw: 0.25 };
}

/** Zem pod zdí: nižší z výšky terénu a kresleného povrchu, na obou lících. */
function wallGround(terrain: Terrain, x: number, z: number): number {
  return Math.min(terrain.heightAt(x, z), terrain.drawnHeightAt?.(x, z) ?? terrain.heightAt(x, z));
}

/** Pata zdi aspoň 0,3 m pod nejnižší zemí na obou stranách. */
function withFoot(terrain: Terrain, x: number, z: number, y: number, tx: number, tz: number): [number, number, number, number] {
  const len = Math.hypot(tx, tz) || 1, nx = -tz / len, nz = tx / len;
  const foot = Math.min(wallGround(terrain, x, z), wallGround(terrain, x + nx * 0.5, z + nz * 0.5), wallGround(terrain, x - nx * 0.5, z - nz * 0.5)) - 0.3;
  return [x, z, y, foot];
}

function feetAlong(terrain: Terrain, pts: [number, number, number][]): [number, number, number, number][] {
  return pts.map(([x, z, y], i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    return withFoot(terrain, x, z, y, b[0] - a[0], b[1] - a[1]);
  });
}

/** Kde pod zdí chybí terén, pata sahá aspoň 0,5 m pod hladinu nebo pod dno. */
function approachFootMissing(terrain: Terrain, pts: [number, number, number, number][], i: number): { missing: boolean; bed: number } {
  const [x, z, y] = pts[i];
  const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
  const tx = b[0] - a[0], tz = b[1] - a[1], len = Math.hypot(tx, tz) || 1;
  const nx = -tz / len, nz = tx / len;
  let missing = false, bed = Infinity;
  for (const s of [1, -1] as const) {
    const ox = x + s * nx * 0.8, oz = z + s * nz * 0.8, h = terrain.heightAt(ox, oz);
    bed = Math.min(bed, h);
    if (terrain.isWater(ox, oz) || h < y - 0.5) missing = true;
  }
  return { missing, bed };
}

function sinkApproachFeet(terrain: Terrain, pts: [number, number, number, number][]): [number, number, number, number][] {
  const gap = pts.map((_, i) => approachFootMissing(terrain, pts, i));
  return pts.map(([x, z, y, foot], i) => {
    const missing = gap[i].missing || (i > 0 && gap[i - 1].missing) || (i + 1 < gap.length && gap[i + 1].missing);
    if (!missing) return [x, z, y, foot];
    return [x, z, y, Math.min(foot, Math.min(terrain.waterLevelAt(x, z), gap[i].bed) - 0.5)];
  });
}

/** Nahradí ostrý lom dvěma body, aby pokos zdi zůstal u osy. */
function chamferWallCorner(pts: [number, number, number][], i: number, cut = 0.4): void {
  const a = pts[i - 1], b = pts[i], c = pts[i + 1];
  if (!a || !c) return;
  const l0 = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, l1 = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1;
  const d0x = (b[0] - a[0]) / l0, d0z = (b[1] - a[1]) / l0, d1x = (c[0] - b[0]) / l1, d1z = (c[1] - b[1]) / l1;
  if (d0x * d1x + d0z * d1z > 0.55) return;
  const u = Math.min(cut, l0 * 0.45, l1 * 0.45);
  pts.splice(i, 1, [b[0] - d0x * u, b[1] - d0z * u, b[2]], [b[0] + d1x * u, b[1] + d1z * u, b[2]]);
}

function densifyWall(pts: [number, number, number][], step = 0.5): [number, number, number][] {
  if (pts.length < 2) return pts;
  const out: [number, number, number][] = [pts[0]];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az, ay] = pts[i], [bx, bz, by] = pts[i + 1], len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(len / step - 1e-9));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      out.push([ax + (bx - ax) * t, az + (bz - az) * t, ay + (by - ay) * t]);
    }
  }
  return out;
}

/** Zeď nebo krycí deska podél lomené čáry; v lomu se líce sejdou bez překryvu. */
function miterWall(pts: [number, number, number, number][], rise: number, thick: number, base = 0): THREE.BufferGeometry {
  const dir = (i: number): [number, number] => {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], len = Math.hypot(bx - ax, bz - az) || 1;
    return [-(bz - az) / len, (bx - ax) / len];
  };
  const miter = pts.map((_, i): [number, number] => {
    const a = dir(Math.max(0, i - 1)), c = dir(Math.min(pts.length - 2, i));
    const k = 1 / Math.max(0.5, 1 + a[0] * c[0] + a[1] * c[1]);
    return [(a[0] + c[0]) * k * thick / 2, (a[1] + c[1]) * k * thick / 2];
  });
  const pos: number[] = [], idx: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => {
    const o = pos.length / 3;
    pos.push(...a, ...b, ...c, ...d);
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };
  const at = (i: number, side: 1 | -1, y: number) => [pts[i][0] + miter[i][0] * side, y, pts[i][1] + miter[i][1] * side];
  for (let i = 0; i + 1 < pts.length; i++) {
    if (Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) < 0.05) continue;
    const foot = (k: number) => base ? pts[k][2] + base : pts[k][3];
    const top = (k: number) => pts[k][2] + base + rise;
    quad(at(i, 1, foot(i)), at(i + 1, 1, foot(i + 1)), at(i + 1, 1, top(i + 1)), at(i, 1, top(i)));
    quad(at(i + 1, -1, foot(i + 1)), at(i, -1, foot(i)), at(i, -1, top(i)), at(i + 1, -1, top(i + 1)));
    quad(at(i, 1, top(i)), at(i + 1, 1, top(i + 1)), at(i + 1, -1, top(i + 1)), at(i, -1, top(i)));
    quad(at(i, -1, foot(i)), at(i + 1, -1, foot(i + 1)), at(i + 1, 1, foot(i + 1)), at(i, 1, foot(i)));
    if (i === 0) quad(at(i, -1, foot(i)), at(i, 1, foot(i)), at(i, 1, top(i)), at(i, -1, top(i)));
    if (i + 2 === pts.length) quad(at(i + 1, 1, foot(i + 1)), at(i + 1, -1, foot(i + 1)), at(i + 1, -1, top(i + 1)), at(i + 1, 1, top(i + 1)));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Spojí úseky lomených čar se společnými konci (do `tol` m) do jedné čáry od prvního úseku oběma směry, úseky obrátí
 * podle potřeby; společný vrchol jen jednou. Úseky, které na řetěz nenavazují, vynechá. null = žádný úsek.
 */
export function chainLines(parts: { p: ArrayLike<number>; heights: number[] }[], tol = 1): { p: number[]; heights: number[] } | null {
  if (!parts.length) return null;
  const pts = (q: { p: ArrayLike<number> }) => Array.from({ length: q.p.length / 2 }, (_, i) => [q.p[i * 2], q.p[i * 2 + 1]]);
  let chain = pts(parts[0]).map((v, i) => [...v, parts[0].heights[i]]);
  const left = parts.slice(1).map((q) => pts(q).map((v, i) => [...v, q.heights[i]]));
  const near = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;
  for (let found = true; found && left.length;) {
    found = false;
    for (let k = 0; k < left.length; k++) {
      const q = left[k], head = chain[0], tail = chain[chain.length - 1];
      if (near(tail, q[0])) chain = [...chain, ...q.slice(1)];
      else if (near(tail, q[q.length - 1])) chain = [...chain, ...q.reverse().slice(1)];
      else if (near(head, q[q.length - 1])) chain = [...q.slice(0, -1), ...chain];
      else if (near(head, q[0])) chain = [...q.reverse().slice(0, -1), ...chain];
      else continue;
      left.splice(k, 1);
      found = true;
      break;
    }
  }
  return { p: chain.flatMap((v) => [v[0], v[1]]), heights: chain.map((v) => v[2]) };
}

/** poloviční délka pilíře Karlova mostu po ose (cutwaterShape) */
const PIER_HALF = 3.2;

/**
 * Oblouky Karlova mostu (16 kamenných oblouků, prague.eu): segmentové klenby mezi líci pilířů a od opěr na břehu
 * (kde deska dosedá níž než 2,5 m nad terén) k prvnímu a poslednímu pilíři. Pod deskou plné čelní zdi (poprsní
 * zdivo), podhled klenby a na čelech tmavší pás klenáků. Vrchol klenby 0,8 m pod deskou (klenák), vzepětí nejvýš
 * 0,4 rozpětí a 0,5 m nad hladinou nebo terénem; kde deska leží nízko nad terénem (nájezd u Malostranské věže), se
 * oblouk nevejde a vynechá se. Mimo oblouky a pilíře (`piers` = postavené pilíře) plné zdivo pod deskou až k zemi.
 * Podhledy kleneb do `soffit` (vlastní barva vrcholů). Vrací počet oblouků.
 */
function charlesArches(p: ArrayLike<number>, cum: number[], heights: number[], hw: number, stations: number[], piers: number[], terrain: Terrain, out: THREE.BufferGeometry[], ring: THREE.BufferGeometry[], soffit: THREE.BufferGeometry[],
  vault: ReturnType<typeof kampaVault>, body: CharlesBody): number {
  let count = 0;
  const covered: [number, number][] = piers.map((s) => [s - PIER_HALF, s + PIER_HALF]);
  const L = cum[cum.length - 1];
  const ground = (x: number, z: number) => (terrain.isWater(x, z) ? terrain.waterLevelAt(x, z) : terrain.heightAt(x, z));
  const clear = (s: number) => { const q = lineAt(p, cum, heights, s); return q.y - 1.4 - ground(q.x, q.z); };
  const abut = (from: number, dir: 1 | -1): number | null => {
    for (let s = from; dir > 0 ? s < L / 2 : s > L / 2; s += dir) if (clear(s) > 2.5) return s;
    return null;
  };
  for (const sp of archSpans(stations, PIER_HALF, abut(0, 1), abut(L, -1))) {
    const measured = vault && sp.s0 === vault.west + PIER_HALF && sp.s1 === vault.east - PIER_HALF ? vault.sections : null;
    const span = sp.s1 - sp.s0, steps = measured ? measured.length - 1 : Math.max(12, Math.ceil(span / 1.2));
    const ss = measured?.map(q => q.s) ?? Array.from({ length: steps + 1 }, (_, i) => sp.s0 + (span * i) / steps);
    const qs = ss.map((s) => lineAt(p, cum, heights, s));
    const crown = Math.min(...qs.map((q) => q.y)) - 1.4 - 0.8;
    const low = Math.max(...[qs[0], qs[steps]].map((q) => ground(q.x, q.z)));
    const rise = Math.min(crown - low - 0.5, span * 0.4);
    if (!measured && rise < 0.6) continue;
    const ar = measured ?? ss.map((s) => archAt(sp.s0, sp.s1, crown, rise, s));
    covered.push([sp.s0, sp.s1]);
    body.arches.push({ s: [...ss], y: ar.map((q) => q.y) });
    for (const side of [1, -1]) {
      const wallLo: number[][] = [], wallHi: number[][] = [], wallN: number[][] = [];
      const ringLo: number[][] = [], ringHi: number[][] = [];
      qs.forEach((q, i) => {
        const nx = -q.az * side, nz = q.ax * side;
        wallLo.push([q.x + nx * hw, ar[i].y, q.z + nz * hw]);
        wallHi.push([q.x + nx * hw, q.y - 1.3, q.z + nz * hw]);
        wallN.push([nx, 0, nz]);
        const o = hw + 0.06;
        ringLo.push([q.x + nx * o, ar[i].y, q.z + nz * o]);
        ringHi.push([q.x + nx * o, Math.min(ar[i].y + 0.75, q.y - 1.35), q.z + nz * o]);
      });
      out.push(strip(wallLo, wallHi, wallN));
      // klenáky kreslí shader: pořadí podél oblouku nese modrá složka
      const g = strip(ringLo, ringHi, wallN), run = [0];
      for (let i = 1; i < qs.length; i++) run.push(run[i - 1] + Math.hypot(ss[i] - ss[i - 1], ar[i].y - ar[i - 1].y));
      const stones = Math.max(9, Math.round(run[run.length - 1] / 0.6)) | 1;
      g.setAttribute('color', new THREE.Float32BufferAttribute(run.flatMap((v) => { const b = v / run[run.length - 1] * stones / 128; return [0.9, CHARLES_RING, b, 0.9, CHARLES_RING, b]; }), 3));
      g.userData.ownColor = true;
      ring.push(g);
    }
    // podhled klenby: normála k ose oblouku (dolů a dovnitř)
    const l: number[][] = [], r: number[][] = [], nn: number[][] = [];
    qs.forEach((q, i) => {
      const nx = -q.az, nz = q.ax;
      l.push([q.x + nx * hw, ar[i].y, q.z + nz * hw]);
      r.push([q.x - nx * hw, ar[i].y, q.z - nz * hw]);
      nn.push([q.ax * ar[i].ns, ar[i].ny, q.az * ar[i].ns]);
    });
    soffit.push(strip(l, r, nn));
    count++;
  }
  // plné zdivo pod deskou mimo oblouky a pilíře (opěry u mosteckých věží, kde se oblouk nevejde)
  let run: number[] = [];
  const flush = () => {
    if (run.length > 1) {
      // po celých metrech by zeď skončila až o metr dřív, než začíná soused: dotáhnout k jeho líci
      const s0 = run[0], s1 = run[run.length - 1], prev = Math.max(...covered.map(([, b]) => b).filter((b) => b < s0)), next = Math.min(...covered.map(([a]) => a).filter((a) => a > s1));
      if (s0 - prev < 1) run.unshift(prev);
      if (next - s1 < 1) run.push(next);
      const qs = run.map((s) => lineAt(p, cum, heights, s)), foot: [number[], number[]] = [[], []];
      body.solids.push({ s0: run[0], s1: run[run.length - 1], lo: foot });
      for (const side of [1, -1]) {
        const lo: number[][] = [], hi: number[][] = [], nn: number[][] = [];
        for (const q of qs) {
          const nx = -q.az * side, nz = q.ax * side, x = q.x + nx * hw, z = q.z + nz * hw;
          lo.push([x, Math.min(ground(x, z), ground(q.x, q.z)) - 0.8, z]);
          foot[side > 0 ? 0 : 1].push(lo[lo.length - 1][1]);
          hi.push([x, q.y - 1.3, z]);
          nn.push([nx, 0, nz]);
        }
        out.push(strip(lo, hi, nn));
      }
    }
    run = [];
  };
  for (let s = 0; s <= L; s += 1) {
    const inside = covered.some(([a, b]) => s > a + 0.3 && s < b - 0.3);
    if (inside || clear(s) < -1) flush(); else run.push(s);
  }
  flush();
  return count;
}

/** dlažba Karlova mostu včetně nájezdu; `cross[i][j]` je výška v odsazení −5 + j/2; `north[i]`/`south[i]` jsou okraje u zdí */
export interface CharlesPaving { p: number[]; heights: number[]; cross?: number[][]; north?: number[]; south?: number[]; approach?: CharlesApproach; body?: [number, number]; approachBox?: [number, number, number, number] }

/** parapet nájezdu: severní zdi OSM, kovová branka v mezeře, jižní zeď nad spádem a zábradlí severní terasy */
export interface CharlesApproach {
  north: [number, number, number, number][][];
  gate: { ax: number; az: number; bx: number; bz: number; y: number };
  south: [number, number, number, number][];
  terrace: [number, number, number, number][];
}

/** těleso Karlova mostu: osa (x, z), výšky desky a po staničení pilíře, líce kleneb a plné zdivo mezi nimi */
export interface CharlesBody {
  p: number[]; heights: number[]; hw: number; water: number;
  /** dlažba včetně nájezdu k břehu; pilíře a parapety zůstávají na ose `p`. `cross` je příčný profil nájezdu. */
  paving?: CharlesPaving;
  /** parapety nájezdu u věže pro běžný model i Ultra */
  approach?: CharlesApproach;
  gap: { s: number; side: 1 | -1; half: number } | null;
  terraceGap?: { s: number; side: 1 | -1; half: number };
  piers: { s: number; water: boolean; bot: number; from: number; to: number }[];
  arches: { s: number[]; y: number[] }[];
  /** plné zdivo od s0 po s1, dolní okraj po metru na obou stranách (normála osy, opačná) */
  solids: { s0: number; s1: number; lo: [number[], number[]] }[];
}

/** Ultra staví most kolem počátku osy; model se pak posune maticí na první bod. */
export function charlesUltraData(body: CharlesBody): CharlesBody {
  const x = body.p[0], z = body.p[1];
  const shift = (p: number[]) => p.map((v, i) => v - (i % 2 ? z : x));
  const run = (pts: [number, number, number, number][]) => pts.map(([px, pz, y, foot]) => [px - x, pz - z, y, foot] as [number, number, number, number]);
  const approach = body.approach && {
    north: body.approach.north.map(run),
    gate: { ax: body.approach.gate.ax - x, az: body.approach.gate.az - z, bx: body.approach.gate.bx - x, bz: body.approach.gate.bz - z, y: body.approach.gate.y },
    south: run(body.approach.south),
    terrace: run(body.approach.terrace),
  };
  const paving = body.paving && {
    ...body.paving, p: shift(body.paving.p),
    approach: body.paving.approach && {
      north: body.paving.approach.north.map(run),
      gate: { ax: body.paving.approach.gate.ax - x, az: body.paving.approach.gate.az - z, bx: body.paving.approach.gate.bx - x, bz: body.paving.approach.gate.bz - z, y: body.paving.approach.gate.y },
      south: run(body.paving.approach.south),
      terrace: run(body.paving.approach.terrace),
    },
  };
  return { ...body, p: shift(body.p), paving, approach };
}

/** těleso mostu, které v Ultra nahrazuje podrobný model */
type BridgeBody = 'charles' | 'palackeho' | 'cech' | 'legii';
const bodyPart = (g: THREE.BufferGeometry, body: BridgeBody): THREE.BufferGeometry => { g.userData = { ...g.userData, body }; return g; };
const charlesPart = (g: THREE.BufferGeometry): THREE.BufferGeometry => bodyPart(g, 'charles');

/** vzdálenosti vrcholů lomené čáry od začátku */
function cumLength(p: ArrayLike<number>): number[] {
  const cum = [0];
  for (let i = 2; i < p.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
  return cum;
}

/** vloží do lomené čáry vrcholy ve vzdálenostech `at` od začátku (mimo konce a ne blíž než 1 m k vrcholu) */
export function insertAlong(p: ArrayLike<number>, cum: number[], at: number[]): number[] {
  const L = cum[cum.length - 1];
  const ds = at.filter((d) => d > 1 && d < L - 1 && cum.every((c) => Math.abs(c - d) >= 1)).sort((a, b) => a - b);
  const out: number[] = [p[0], p[1]];
  let k = 0;
  for (let i = 1; i < cum.length; i++) {
    while (k < ds.length && ds[k] < cum[i]) {
      const t = (ds[k] - cum[i - 1]) / (cum[i] - cum[i - 1]);
      out.push(p[i * 2 - 2] + (p[i * 2] - p[i * 2 - 2]) * t, p[i * 2 - 1] + (p[i * 2 + 1] - p[i * 2 - 1]) * t);
      k++;
    }
    out.push(p[i * 2], p[i * 2 + 1]);
  }
  return out;
}

/**
 * Materiál dávky mostů: díly se poznají podle barvy vrcholů (instance mají jednotkovou matici, poloha a normála
 * vrcholu jsou světové). Horní plocha dlažby Karlova mostu dostane kostky ~11 cm v řadách (jako pěší zóny
 * v RoadMeshes), svislé kamenné plochy (parapety, pilíře, schody) spáry kvádrového zdiva 1,1 × 0,55 m.
 * Odkrytá horní plocha bez dlažby používá jemné zrno. Z dálky vzor plynule mizí (fwidth), aby nevzniklo moaré.
 */
const MASONRY = Object.values(PALACKEHO_STONE).map(c => new THREE.Color(c));
/** osa, od které se na zaoblených pilířích odměřuje úhel */
const ROUND_AXIS = new THREE.Vector2(PALACKEHO_FRAME.ux, PALACKEHO_FRAME.uz);

/**
 * Vzory Palackého mostu (BRIDGE_PATTERN): klenáky ve věnci, kuželky mezi sloupky a konzoly pod chodníkem.
 * v.x = zelená složka (druh), v.y = 0–1 podle druhu, `along` = metry podél plochy. V dálce přejdou v průměr.
 */
const PATTERN_GLSL = `
vec3 bridgePattern(vec2 v, float along) {
  bool bay = v.x > 0.033; // oblý arkýř: tři pole po obvodu, na krajích půl sloupku
  if (bay) along = (v.x - 0.036) / 0.012 * 6.6 + 0.21;
  float px = fwidth(along);
  if (v.x < 0.007) { // 45 střídavě světlých a tmavých klenáků (most Legií)
    float t = v.y * 45.0, w = fwidth(t), tone = 0.90 + 0.20 * bh2(vec2(floor(t), 3.0));
    float light = 1.0 - smoothstep(0.25 - w, 0.25 + w, abs(fract(t * 0.5) - 0.5) );
    return mix(vec3(0.221, 0.202, 0.166), mix(vec3(0.155, 0.145, 0.125), vec3(0.287, 0.259, 0.207), light) * tone, 1.0 - smoothstep(0.35, 0.9, w));
  }
  if (v.x < 0.015) { // 39 klenáků v oblouku
    float t = v.y * 39.0, f = fract(t), w = fwidth(t);
    float joint = 1.0 - smoothstep(0.03, 0.07 + w, min(f, 1.0 - f));
    float shown = 1.0 - smoothstep(0.3, 0.8, w);
    return vec3(0.088, 0.086, 0.084) * mix(0.88, (0.78 + 0.44 * bh2(vec2(floor(t), 7.0))) * (1.0 - 0.6 * joint), shown);
  }
  if (bay || v.x < 0.025) { // sloupek a pět kuželek v poli po 2,2 m
    vec3 stone = vec3(0.155, 0.135, 0.105), marble = vec3(0.42, 0.37, 0.29), gap = vec3(0.035, 0.034, 0.032);
    float u = mod(along, 2.2), shown = 1.0 - smoothstep(0.08, 0.3, px);
    float c = abs(fract((u - 0.42) / 0.356) - 0.5) * 0.356;
    float h = (v.y - 0.19) / 0.81; // pod kuželkami je sokl
    float half_ = h < 0.1 ? 0.135 : h < 0.72 ? mix(0.07, 0.135, (h - 0.1) / 0.62)
      : h < 0.86 ? mix(0.135, 0.06, (h - 0.72) / 0.14) : 0.135;
    float solid = 1.0 - smoothstep(half_ - px * 0.5, half_ + px * 0.5 + 0.004, c);
    vec3 fill = mix(gap, marble * (0.72 + 0.28 * smoothstep(0.0, 0.1, half_ - c)), solid);
    return mix(vec3(0.17, 0.152, 0.122), u < 0.42 || h < 0.0 ? stone : fill, shown);
  }
  // konzola 0,42 m po 1,35 m, u zdi hlubší stín
  float c = abs(fract(along / 1.35) - 0.5) * 1.35, shown = 1.0 - smoothstep(0.2, 0.7, px);
  float solid = 1.0 - smoothstep(0.21 - px * 0.5, 0.21 + px * 0.5 + 0.01, c);
  return mix(vec3(0.075), mix(vec3(0.042) + 0.03 * v.y, vec3(0.135, 0.128, 0.115), solid), shown);
}`;

/**
 * Karlův most ve střední kvalitě: řady kvádrů s ojedinělými zčernalými a světlými kusy, svislé stékance a tmavý pás
 * u hladiny, střídavě světlé a tmavší klenáky a tmavá kamenná krytina zhlaví. Průměr zdi odpovídá barvě vrcholů.
 */
const CHARLES_GLSL = `
vec3 charlesWall(vec3 base, vec3 n, vec3 p) {
  float along = dot(p.xz, normalize(vec2(-n.z, n.x))), px = max(fwidth(along), fwidth(p.y)), row = floor(p.y / 0.44);
  vec2 q = vec2(along / 1.02 + bh2(vec2(row, 7.0)) * 3.0, p.y / 0.44), id = floor(q), e = min(fract(q), 1.0 - fract(q)) * vec2(1.02, 0.44);
  float a = bh2(id), b = bh2(id + 41.0), w = max(0.016, px * 0.6), seen = 1.0 - smoothstep(0.1, 0.22, px);
  float run = bridgeCloud(vec2(along * 0.8, p.y * 0.11)), grime = smoothstep(0.5, 0.85, run);
  // zčernalý kvádr v tmavém pruhu se už skoro neztmaví, jinak by vypadal jako díra
  float tone = (0.88 + 0.26 * a) * (b > 0.92 ? mix(0.7, 1.0, min(grime * 1.6, 1.0)) : b < 0.1 ? 1.14 : 1.0);
  // spára se s dálkou rozšiřuje na bod obrazu a slábne, vodorovné řady jsou proto čitelné i z druhého břehu
  float joint = max(1.0 - smoothstep(w * 0.6, w * 1.6, e.y), 0.7 * (1.0 - smoothstep(w * 0.6, w * 1.6, e.x))) * 0.27 * min(1.0, 0.04 / w) * seen;
  vec3 c = base * 1.08 * mix(1.0, tone, 1.0 - smoothstep(0.16, 0.45, px)) * (1.0 - 0.34 * grime) * (1.0 - joint);
  float damp = 1.0 - smoothstep(0.35, 1.5, p.y - uCharlesWater + 0.3 * (run - 0.5));
  return c * mix(vec3(1.0), vec3(0.5, 0.52, 0.46), damp);
}
vec3 charlesRing(float t) {
  float w = fwidth(t), f = fract(t), a = bh2(vec2(floor(t), 5.0));
  float joint = (1.0 - smoothstep(0.03, 0.06 + w, min(f, 1.0 - f))) * (1.0 - smoothstep(0.3, 0.7, w));
  vec3 tone = mix(vec3(0.235, 0.2, 0.15), vec3(0.1, 0.086, 0.068), smoothstep(0.62, 0.7, a)) * (0.85 + 0.3 * bh2(vec2(floor(t), 9.0)));
  return mix(vec3(0.187, 0.16, 0.121), tone, 1.0 - smoothstep(0.5, 1.2, w)) * (1.0 - 0.45 * joint);
}
vec3 charlesRoof(vec3 base, vec3 p) {
  float px = fwidth(p.y), f = fract(p.y / 0.42), w = max(0.03, px * 0.8);
  float lap = (1.0 - smoothstep(w * 0.5, w * 1.5, min(f, 1.0 - f) * 0.42)) * (1.0 - smoothstep(0.08, 0.2, px));
  return base * (0.88 + 0.3 * bh2(vec2(floor(p.y / 0.42), 3.0))) * (1.0 - 0.4 * lap);
}`;

function bridgeMaterial(deck: THREE.Color, paving: THREE.Color, stone: THREE.Color, soffit: THREE.Color, asphalt: THREE.Color, rail: THREE.Color, portalMask: PortalBridgeMask, charlesWater: number): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uSettTone = { value: settToneTexture() };
    sh.uniforms.uDeck = { value: deck };
    sh.uniforms.uVltavskaTiles = { value: VLTAVSKA_TILES };
    sh.uniforms.uVltavskaPaving = { value: VLTAVSKA_PAVING };
    sh.uniforms.uPaving = { value: paving };
    sh.uniforms.uKampa = { value: new THREE.Color(KAMPA_PAVING) };
    sh.uniforms.uStone = { value: stone };
    sh.uniforms.uNegrelli = { value: NEGRELLI_STONE };
    sh.uniforms.uSoffit = { value: soffit };
    sh.uniforms.uMasonry = { value: MASONRY };
    sh.uniforms.uCharles = { value: [CHARLES_STONE.wall, CHARLES_STONE.roof, CHARLES_STONE.vault] };
    sh.uniforms.uTrojaDam = { value: [new THREE.Color(TROJA_CONCRETE), new THREE.Color(TROJA_WET)] };
    sh.uniforms.uCharlesWater = { value: charlesWater };
    sh.uniforms.uRoundAxis = { value: ROUND_AXIS };
    sh.uniforms.uRoadDeck = { value: asphalt };
    sh.uniforms.uRail = { value: rail };
    sh.uniforms.uPanelRail = { value: new THREE.Color(PANEL_RAIL_COLOR) };
    sh.uniforms.uTunnelPortalCount = portalMask.count;
    sh.uniforms.uTunnelPortalAxes = portalMask.axes;
    sh.uniforms.uTunnelPortalLimits = portalMask.limits;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBW; varying vec3 vBN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBW = position; vBN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
#define BRIDGE_SURFACE_WET
#ifdef TUNNEL_CUT
uniform vec3 uRoadDeck; uniform vec3 uRail; uniform vec3 uPanelRail; uniform int uTunnelPortalCount; uniform vec4 uTunnelPortalAxes[${MAX_PORTAL_CUTS}]; uniform vec4 uTunnelPortalLimits[${MAX_PORTAL_CUTS}];
#endif
${settToneGlsl}
uniform vec3 uMasonry[6]; uniform vec3 uCharles[3]; uniform vec3 uTrojaDam[2]; uniform float uCharlesWater; uniform vec2 uRoundAxis; uniform vec3 uDeck; uniform vec3 uVltavskaTiles; uniform vec3 uVltavskaPaving; uniform vec3 uPaving; uniform vec3 uKampa; uniform vec3 uStone; uniform vec3 uNegrelli; uniform vec3 uSoffit; varying vec3 vBW; varying vec3 vBN;
float bh2(vec2 p){ p = fract(mod(p, 256.0) * vec2(0.1031, 0.11369)); p += dot(p, p + 34.56); return fract(p.x * p.y); }
bool bridgeTone(vec3 a, vec3 b){ return all(lessThan(abs(a - b), vec3(0.004))); }
float bridgeCloud(vec2 q){ vec2 i = floor(q), f = smoothstep(0.0, 1.0, fract(q));
  return mix(mix(bh2(i), bh2(i + vec2(1,0)), f.x), mix(bh2(i + vec2(0,1)), bh2(i + vec2(1,1)), f.x), f.y); }
bool bridgeKey(vec3 a, vec3 b){ return all(lessThan(abs(a - b), vec3(0.0006))); }
// 0 jiný povrch, 1 žula, 2 pískovec, 3 růžová žula, 4 klidný kámen opěrné zdi; záporně na zaoblené ploše
int bridgeStone(vec3 c){ return bridgeKey(c, uMasonry[0]) ? 1 : bridgeKey(c, uMasonry[1]) ? 2 : bridgeKey(c, uMasonry[2]) ? 3 :
  bridgeKey(c, uMasonry[3]) ? -1 : bridgeKey(c, uMasonry[4]) ? -3 : bridgeKey(c, uMasonry[5]) ? 4 : 0; }
vec3 bridgeMasonry(int stone, vec3 base, vec3 n, vec3 p){
  int kind = abs(stone);
  float along = stone < 0 ? atan(abs(dot(n.xz, vec2(-uRoundAxis.y, uRoundAxis.x))), dot(n.xz, uRoundAxis)) * (kind == 3 ? 1.4 : 2.6)
    : dot(p.xz, normalize(vec2(-n.z, n.x)));
  float row = floor(p.y / 0.55 + 0.001);
  vec2 q = vec2(along / 1.1 + 0.5 * mod(row, 2.0), p.y / 0.55 + 0.001), id = floor(q);
  vec2 e = min(fract(q), 1.0 - fract(q)) * vec2(1.1, 0.55);
  float px = max(fwidth(along), fwidth(p.y)), a = bh2(id), b = bh2(id + 41.0);
  float joint = (1.0 - smoothstep(0.012, 0.03, min(e.x, e.y))) * (1.0 - smoothstep(0.02, 0.06, px));
  // odstíny celých kvádrů jsou vidět mnohem dál než spáry
  float shown = 1.0 - smoothstep(0.12, 0.4, px), grime = bridgeCloud(vec2(along, p.y) * vec2(0.3, 0.45));
  vec3 sooty = vec3(0.098, 0.090, 0.079), tone, far;
  if (kind == 2) {
    tone = base * (0.72 + 0.56 * a) * (b > 0.93 ? vec3(1.0, 0.68, 0.5) : vec3(1.0));
    tone = mix(tone, sooty * (0.75 + 0.5 * a), 0.85 * smoothstep(0.42, 0.72, 0.55 * grime + 0.45 * b));
    far = mix(base, sooty, 0.42);
  } else if (kind == 3) {
    tone = mix(base * (0.62 + 0.66 * a), sooty, 0.7 * smoothstep(0.45, 0.85, 0.5 * grime + 0.5 * b));
    far = mix(base * 0.95, sooty, 0.3);
  } else if (kind == 4) {
    // Klidný kámen opěrných zdí (shodný s RoadMeshes.ts: 0,8..1,2 bez oranžových bloků a sazí).
    tone = base * (0.8 + 0.4 * a);
    far = base;
  } else { tone = base * (0.62 + 0.72 * a * a + 0.3 * grime); far = base; }
  return mix(far, tone, shown) * (1.0 - 0.4 * joint);
}
${KAMPA_GLSL}
${PATTERN_GLSL}
${CHARLES_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 nb = normalize(vBN);
  bridgeWetClass = nb.y > 0.7 ? 0.66 : 0.0;
#ifdef TUNNEL_CUT
  #pragma unroll_loop_start
  for ( int i = 0; i < ${MAX_PORTAL_CUTS}; i ++ ) {
    if (UNROLLED_LOOP_INDEX < uTunnelPortalCount) {
      vec4 axis = uTunnelPortalAxes[ UNROLLED_LOOP_INDEX ], limits = uTunnelPortalLimits[ UNROLLED_LOOP_INDEX ];
      vec2 delta = axis.zw - axis.xy; float length = length(delta);
      if (length > 0.0) {
        vec2 forward = delta / length, offset = vBW.xz - axis.xy;
        float s = dot(offset, forward), side = abs(dot(offset, vec2(forward.y, -forward.x)));
        bool inCut = s >= 0.0 && s <= length && side < limits.x + ${PORTAL_BRIDGE_SHOULDER.toFixed(1)} && vBW.y >= limits.y && vBW.y <= limits.z;
        bool sideWall = abs(nb.y) < 0.35;
        bool asphaltDeck = abs(nb.y) > 0.7 && s >= limits.w && side < limits.x && all(lessThan(abs(vColor.rgb - uRoadDeck), vec3(0.004)));
        bool railCap = abs(nb.y) > 0.7 && (bridgeTone(vColor.rgb, uRail) || bridgeTone(vColor.rgb, uPanelRail));
        // Světlá deska pod asfaltem by zakryla podlahu zářezu. Bez zářezu před ústím podlaha začíná až za přesahem asfaltu.
        float slabStart = limits.w > ${NO_LEAD_DECK_START.toFixed(1)} ? ${PORTAL_BRIDGE_APPROACH.toFixed(1)} : limits.w;
        bool slabTop = nb.y > 0.7 && s >= slabStart && side < limits.x && all(lessThan(abs(vColor.rgb - uDeck), vec3(0.004)));
        if (inCut && (sideWall || asphaltDeck || slabTop || railCap)) discard;
      }
    }
  }
  #pragma unroll_loop_end
#endif
  if (nb.y > 0.7 && all(lessThan(abs(vColor.rgb - uPaving), vec3(0.004)))) {
    // Derivace patří před posun řad: na jejich hranici by skočila o půl kostky a ve spárách by svítily čárkované linky.
    vec2 p = vBW.xz * 9.0; float px = max(fwidth(p.x), fwidth(p.y));
    vec3 tone = settTone(p);
    float near = 1.0 - smoothstep(0.10, 0.55, px);
    p.x += 0.5 * mod(floor(p.y), 2.0); vec2 c = fract(p) - 0.5;
    vec2 a = abs(c) * vec2(1.0, 1.1); float d = mix(max(a.x, a.y), length(a), 0.45);
    float grout = smoothstep(0.4, 0.5, d); float st = 0.98 + 0.14 * tone.g;
    diffuseColor.rgb *= mix(0.85, mix(st, 0.55, grout), near) + tone * 0.48;
  } else if (bridgeTone(vColor.rgb, uKampa)) {
    vec3 k = kampaSpot(vBW.xz);
    if (nb.y < 0.7) k.z = 0.1; // líc obrubníku
    diffuseColor.rgb = kampaTone(k, max(fwidth(vBW.x), fwidth(vBW.z)));
    if (nb.y > 0.7 && (k.z < 0.0 || k.z > 0.2)) {
      // kostky vozovky v řadách napříč, mozaika drobná, okolní dlažba jako na ostatních mostcích
      vec2 p = k.xy * (k.z < 0.0 ? 7.5 : k.z - 0.2 < kampaWalk(k) ? 16.0 : 9.0); p.x += 0.5 * mod(floor(p.y), 2.0); vec2 c = fract(p) - 0.5;
      float near = 1.0 - smoothstep(0.25, 0.6, max(fwidth(vBW.x), fwidth(vBW.z)) * (k.z < 0.0 ? 7.5 : 16.0));
      vec2 a = abs(c) * vec2(1.0, 1.1); float d = mix(max(a.x, a.y), length(a), 0.45);
      diffuseColor.rgb *= mix(0.92, mix(0.82 + 0.32 * bh2(floor(p)), 0.55, smoothstep(0.4, 0.5, d)), near);
    }
  } else if (bridgeKey(vColor.rgb, uVltavskaPaving)) {
    // Stejný rozměr a průběh spáry jako u dlaždic navazující pěšiny v RoadMeshes.
    vec2 c = abs(fract(vBW.xz * 2.5) - 0.5);
    float grout = smoothstep(0.4, 0.5, max(c.x, c.y));
    diffuseColor.rgb *= (1.0 - 0.18 * grout) * (0.93 + 0.1 * bh2(floor(vBW.xz * 3.0)));
  } else if (nb.y > 0.7 && (bridgeTone(vColor.rgb, uDeck) || bridgeTone(vColor.rgb, uVltavskaTiles))) {
    // Mapa lamp nerozlišuje patra. Madla Štvanické lávky svítí přímo na desku, ne na trávu pod ní.
    if (vColor.r > uDeck.r + 0.001) {
      diffuseColor.r -= 0.001953125;
      ${nightOnly('totalEmissiveRadiance += diffuseColor.rgb * vec3(0.26, 0.224, 0.172) * uLampK.x;')}
    }
    // Odkrytá mostovka bez dlažby: světlé zrno a jemná nepravidelnost povrchu v metrech.
    vec2 p = vBW.xz * 24.0;
    float near = 1.0 - smoothstep(0.18, 0.65, max(fwidth(p.x), fwidth(p.y)));
    float grain = bh2(floor(p)) - 0.5;
    vec2 q = vBW.xz * 2.5;
    vec2 f = smoothstep(vec2(0.0), vec2(1.0), fract(q));
    vec2 i = floor(q);
    float tone = mix(mix(bh2(i), bh2(i + vec2(1,0)), f.x),
      mix(bh2(i + vec2(0,1)), bh2(i + vec2(1,1)), f.x), f.y);
    float far = 1.0 - smoothstep(0.14, 0.65, max(fwidth(q.x), fwidth(q.y)));
    diffuseColor.rgb *= 1.0 + 0.24 * grain * near + 0.13 * (tone - 0.5) * far;
  } else if (vColor.r > 0.89 && vColor.r < 0.91 && abs(vColor.g - 0.14) < 0.01) {
    diffuseColor.rgb = charlesRing(vColor.b * 128.0);
  } else if (bridgeKey(vColor.rgb, uCharles[1]) || bridgeKey(vColor.rgb, uCharles[2])) {
    diffuseColor.rgb = charlesRoof(vColor.rgb, vBW);
  } else if (abs(nb.y) < 0.3 && bridgeKey(vColor.rgb, uCharles[0])) {
    diffuseColor.rgb = charlesWall(vColor.rgb, nb, vBW);
  } else if (vColor.r > 0.89 && vColor.r < 0.91 && vColor.g < 0.05) {
    diffuseColor.rgb = bridgePattern(vColor.gb, dot(vBW.xz, normalize(vec2(-nb.z, nb.x) + vec2(1e-5, 0.0))));
  } else if (abs(nb.y) < 0.3 && (bridgeTone(vColor.rgb, uTrojaDam[0]) || bridgeTone(vColor.rgb, uTrojaDam[1]))) {
    // litý beton hráze v Troji: pracovní spáry po výšce bednění, otisk prken, skvrny a zateklé pruhy od koruny
    float along = dot(vBW.xz, normalize(vec2(-nb.z, nb.x))), px = max(fwidth(along), fwidth(vBW.y));
    float near = 1.0 - smoothstep(0.012, 0.05, px), mid = 1.0 - smoothstep(0.08, 0.35, px);
    vec2 board = vec2(along / 2.75, vBW.y / 0.18), lift = vec2(along, vBW.y / 1.1);
    float plank = bh2(floor(board) + 17.0) - 0.5, seam = 1.0 - smoothstep(0.02, 0.10, min(fract(board.y), 1.0 - fract(board.y)));
    float pour = 1.0 - smoothstep(0.006, 0.022, min(fract(lift.y), 1.0 - fract(lift.y)));
    float blot = bridgeCloud(vec2(along * 0.7, vBW.y * 1.1)) * 0.6 + bridgeCloud(vec2(along * 2.9, vBW.y * 3.7)) * 0.4 - 0.5;
    float streak = smoothstep(0.52, 0.9, bridgeCloud(vec2(along * 2.3, vBW.y * 0.22)) * 0.65 + bridgeCloud(vec2(along * 7.0, vBW.y * 0.5)) * 0.35);
    float grain = bridgeCloud(vec2(along, vBW.y) * 26.0) - 0.5;
    diffuseColor.rgb *= 1.0 + mid * (0.26 * blot - 0.20 * streak - 0.16 * pour) + near * (0.10 * plank - 0.10 * seam + 0.12 * grain);
    if (bridgeTone(vColor.rgb, uTrojaDam[1])) diffuseColor.rgb *= mix(vec3(1.0), vec3(0.80, 0.92, 0.70), mid * smoothstep(-0.2, 0.3, blot)); // řasy u hladiny
  } else if (abs(nb.y) < 0.3 && bridgeStone(vColor.rgb) != 0) {
    diffuseColor.rgb = bridgeMasonry(bridgeStone(vColor.rgb), vColor.rgb, nb, vBW);
  } else if (abs(nb.y) < 0.3 && (bridgeTone(vColor.rgb, uStone) || bridgeTone(vColor.rgb, uNegrelli))) {
    float along = dot(vBW.xz, normalize(vec2(-nb.z, nb.x)));
    float row = floor(vBW.y / 0.55);
    vec2 q = vec2(along / 1.1 + 0.5 * mod(row, 2.0), vBW.y / 0.55);
    vec2 e = min(fract(q), 1.0 - fract(q)) * vec2(1.1, 0.55);
    float joint = 1.0 - smoothstep(0.012, 0.03, min(e.x, e.y));
    float near = 1.0 - smoothstep(0.02, 0.06, max(fwidth(along), fwidth(vBW.y)));
    float block = 0.9 + 0.2 * bh2(floor(q));
    diffuseColor.rgb *= mix(1.0, block * (1.0 - 0.4 * joint), near);
  }
}`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{
  vec3 soffitNormal = normalize(vBN);
  // podhled leží ve stínu mostu: mapa stínů na dálku nesahá a okolní světlo zastínění nezná
  // platí pro barvu podhledu i pro každý spodní líc (ploché desky, trámy a klenby ostatních mostů mají vlastní barvy);
  // konzoly pod vyloženým chodníkem mají slabší stín, který už kreslí jejich vzor
  bool patterned = vColor.r > 0.89 && vColor.r < 0.91 && vColor.g < 0.05, console = patterned && vColor.g > 0.025 && vColor.g < 0.033;
  float facingDown = smoothstep(0.1, 0.65, -soffitNormal.y);
  float shaded = console ? 0.0 : all(lessThan(abs(vColor.rgb - uSoffit), vec3(0.004))) ? 1.0 : facingDown;
  reflectedLight.directDiffuse *= 1.0 - 0.7 * shaded; reflectedLight.directSpecular *= 1.0 - 0.8 * shaded;
  reflectedLight.indirectDiffuse *= 1.0 - 0.5 * shaded; reflectedLight.indirectSpecular *= 1.0 - 0.6 * shaded;
  if (console) { reflectedLight.directDiffuse *= 0.5; reflectedLight.indirectDiffuse *= 0.6; }
  // zdivo, klenáky a konzoly jsou pod mostovkou: lampy nad ní na ně nesvítí, mapa světel výšku nezná
  if (bridgeStone(vColor.rgb) != 0 || console || (patterned && vColor.g < 0.015)) totalEmissiveRadiance *= 0.2;
  if (facingDown > 0.0) {
    // odraz od hladiny slábne s oblohou, v noci by jinak klenby svítily
    float skyLight = 1.0;
    #if NUM_HEMI_LIGHTS > 0
    skyLight = mix(0.08, 1.0, smoothstep(0.36, 1.1, dot(hemisphereLights[0].skyColor, vec3(0.2126, 0.7152, 0.0722))));
    #endif
    reflectedLight.indirectDiffuse += mix(diffuseColor.rgb, uSoffit, 0.35) * 0.12 * skyLight * facingDown;
  }
}`);
  };
  applyContactShade(mat, 'vBW');
  applySnow(mat, 0.8);
  applyLampLight(mat, 'bridge');
  plowBridges(mat);
  return mat;
}

/** Rohy a normály kvádru v pořadí `BoxGeometry` bez dělení stěn. */
const BOX_CORNERS = new THREE.BoxGeometry(2, 2, 2);
/** Totéž co `BoxGeometry` bez uv a skupin (dávka mostů je nemá); mosty jich při startu staví tisíce. */
/** Svislý prut 0,04 × 1,1 × 0,04: čtyři boční stěny, 8 trojúhelníků. */
export function railBar(x: number, y: number, z: number): THREE.BufferGeometry {
  const hw = 0.02, y0 = y - 0.55, y1 = y + 0.55;
  const faces: [number, number, number, number, number, number][] = [
    [hw, 0, 0, 1, 0, 0], [-hw, 0, 0, -1, 0, 0], [0, 0, hw, 0, 0, 1], [0, 0, -hw, 0, 0, -1],
  ];
  const pos = new Float32Array(48), nor = new Float32Array(48), idx = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 8, 10, 11, 12, 13, 14, 12, 14, 15];
  faces.forEach(([ox, , oz, nx, ny, nz], f) => {
    const tx = oz === 0 ? 0 : hw, tz = ox === 0 ? 0 : hw;
    const corners = [
      [x + ox - tx, y0, z + oz - tz], [x + ox + tx, y0, z + oz + tz],
      [x + ox + tx, y1, z + oz + tz], [x + ox - tx, y1, z + oz - tz],
    ];
    if (nx > 0 || nz < 0) corners.reverse();
    corners.forEach((c, i) => {
      const o = (f * 4 + i) * 3;
      pos[o] = c[0]; pos[o + 1] = c[1]; pos[o + 2] = c[2];
      nor[o] = nx; nor[o + 1] = ny; nor[o + 2] = nz;
    });
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return g.setIndex(idx);
}

function box(w: number, h: number, d: number): THREE.BufferGeometry {
  if (!(w > 0 && h > 0 && d > 0)) return new THREE.BoxGeometry(w, h, d);
  const corners = BOX_CORNERS.attributes.position.array, pos = new Float32Array(corners.length);
  for (let i = 0; i < pos.length; i += 3) {
    pos[i] = corners[i] * (w / 2); pos[i + 1] = corners[i + 1] * (h / 2); pos[i + 2] = corners[i + 2] * (d / 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute((BOX_CORNERS.attributes.normal.array as Float32Array).slice(), 3));
  return g.setIndex(BOX_CORNERS.index); // pořadí vrcholů se dál jen čte, sdílí se
}

const VLTAVSKA_END_STEPS = 6, VLTAVSKA_END_COLUMNS = 8;
const BRIDGE_ASPHALT_LIFT = 0.04;
/** Nad terénem tak, aby asfalt nájezdu ležel nad vozovkou ulice pod ním. */
const ABOVE_STREET = 0.07;

/** Poslední pole 40706224 dosedá po celé šířce na vozovku 628818164.
 * Stejné trojúhelníky nesou kola a tvoří asfalt, za čelem není kolizní přesah. */
function vltavskaRoadEnd(seg: DeckSeg, depth: number, terrain: Terrain, previousHeight: (x: number, z: number) => number) {
  const { ux, uz, length, station, offset } = deckFrame(seg.ax, seg.az, seg.bx, seg.bz);
  const along = VLTAVSKA_END_STEPS, across = VLTAVSKA_END_COLUMNS, lift = BRIDGE_ASPHALT_LIFT;
  const starts = Array.from({ length: across + 1 }, (_, j) => {
    const u = seg.hw * (2 * j / across - 1);
    return Math.max(seg.ha, previousHeight(seg.ax + uz * u, seg.az - ux * u));
  });
  const rows: RoofPoint[][] = Array.from({ length: along + 1 }, (_, i) => {
    const t = i / along, d = length * t, t2 = t * t, t3 = t2 * t;
    return Array.from({ length: across + 1 }, (_, j): RoofPoint => {
      const u = seg.hw * (2 * j / across - 1);
      const ex = seg.bx + uz * u, ez = seg.bz - ux * u;
      const ground = terrain.heightAt(ex, ez);
      const end = ground + carriageLift('primary_link') - lift;
      const slope = terrain.heightAt(ex + ux, ez + uz) - ground;
      // Na horní hraně navazuje původní sklon, u ulice sklon z DMR o metr dál.
      const y = starts[j] + (3 * t2 - 2 * t3) * (end - starts[j])
        + (t3 - 2 * t2 + t) * (seg.hb - seg.ha) + (t3 - t2) * slope * length;
      return [seg.ax + ux * d + uz * u, y, seg.az + uz * d - ux * u];
    });
  });
  const height = (x: number, z: number) => {
    const t = station(x, z) / length, u = (offset(x, z) / seg.hw + 1) / 2;
    if (t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) return null;
    const i = Math.max(0, Math.min(along - 1, Math.floor(t * along)));
    const j = Math.max(0, Math.min(across - 1, Math.floor(u * across)));
    const a = rows[i][j], b = rows[i + 1][j], c = rows[i][j + 1], d = rows[i + 1][j + 1];
    return roofTriangleHeight(x, z, a, b, c) ?? roofTriangleHeight(x, z, b, d, c) ?? null;
  };
  const top = rows.map(row => row.map(([x, y, z]) => [x, y + lift, z]));
  const up = rows[0].map(() => [0, 1, 0]);
  const pos = top.flat(2), indices: number[] = [];
  for (let i = 0; i < along; i++) for (let j = 0; j < across; j++) {
    const a = i * (across + 1) + j, b = a + across + 1;
    indices.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const asphalt = new THREE.BufferGeometry();
  asphalt.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  asphalt.setIndex(indices);
  asphalt.computeVertexNormals();
  const bottom = rows.map((row, i) => row.map(([x, y, z]) => [x, y - Math.max(0.1, depth * (1 - i / along)), z]));
  const body: THREE.BufferGeometry[] = [];
  for (const [j, side] of [[0, -1], [across, 1]]) {
    body.push(strip(top.map(row => row[j]), bottom.map(row => row[j]), top.map(() => [side * uz, 0, -side * ux])));
  }
  const down = up.map(() => [0, -1, 0]);
  for (let i = 0; i < along; i++) body.push(strip(bottom[i], bottom[i + 1], down));
  return { height, end: rows[along][across / 2][1], body, asphalt };
}

/** Konec nájezdu u ulice: oba rohy vezmou výšku vozovky přímo pod sebou, vnitřní hrana zůstane v úrovni sousedního dílu. */
function streetEnd(seg: DeckSeg, end: boolean, atStart: boolean, terrain: Terrain, kind: string): void {
  if (!end) return;
  const len = Math.hypot(seg.bx - seg.ax, seg.bz - seg.az) || 1;
  const ux = (seg.bx - seg.ax) / len, uz = (seg.bz - seg.az) / len;
  const x = atStart ? seg.ax : seg.bx, z = atStart ? seg.az : seg.bz;
  const lift = carriageLift(kind);
  const left = terrain.heightAt(x - uz * seg.hw, z + ux * seg.hw) + lift;
  const right = terrain.heightAt(x + uz * seg.hw, z - ux * seg.hw) + lift;
  if (atStart) { seg.haL = left; seg.haR = right; seg.ha = (left + right) / 2; seg.hbL = seg.hbR = seg.hb; }
  else { seg.hbL = left; seg.hbR = right; seg.hb = (left + right) / 2; seg.haL = seg.haR = seg.ha; }
}

/** výška desky v bodě; u nájezdu s příčným sklonem interpoluje rohy, jinak jen osu */
function deckSurface(s: DeckSeg, x: number, z: number, t: number): number {
  if (s.haL === undefined || s.haR === undefined || s.hbL === undefined || s.hbR === undefined) return s.ha + (s.hb - s.ha) * t;
  const len = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1;
  const lat = ((x - (s.ax + (s.bx - s.ax) * t)) * (s.bz - s.az) - (z - (s.az + (s.bz - s.az) * t)) * (s.bx - s.ax)) / len;
  const u = Math.max(-1, Math.min(1, lat / (s.hw || 1)));
  const left = s.haL + (s.hbL - s.haL) * t, right = s.haR + (s.hbR - s.haR) * t;
  return u >= 0 ? s.ha + (s.hb - s.ha) * t + (right - (s.ha + (s.hb - s.ha) * t)) * u
    : s.ha + (s.hb - s.ha) * t + (left - (s.ha + (s.hb - s.ha) * t)) * -u;
}

/** Podíl délky dílu měřený mezi řezy v lomech osy: sousední díly mají na řezu stejnou výšku i na vnější hraně.
 * Za řezem, kde navazuje sousední díl, vrací null: prodloužený sklon by tam vytvořil hrbol. */
function mitredT(s: DeckSeg, x: number, z: number, raw: number): number | null {
  const { ux, uz } = deckFrame(s.ax, s.az, s.bx, s.bz);
  const cut = (jx = ux, jz = uz) => { const l = Math.hypot(ux + jx, uz + jz) || 1; return [(ux + jx) / l, (uz + jz) / l]; };
  const [sx, sz] = cut(s.joinPrevUx, s.joinPrevUz), [ex, ez] = cut(s.joinNextUx, s.joinNextUz);
  const a = (x - s.ax) * sx + (z - s.az) * sz, b = (s.bx - x) * ex + (s.bz - z) * ez;
  if ((a < -.05 && s.joinPrevUx !== undefined) || (b < -.05 && s.joinNextUx !== undefined)) return null;
  return a + b > .01 ? a / (a + b) : raw;
}

/** Jižní nájezd pokračuje v ose lávky, aby oba líce dosedly v celé šířce. */
function zofinSouthToe(s: DeckSeg): [number, number] {
  const { ux, uz } = deckFrame(s.ax, s.az, s.bx, s.bz);
  return [s.bx + ux * 2.4, s.bz + uz * 2.4];
}

/** Přesná obdélníková opora odpovídající hranaté desce gradedSlab bez přesahu za konce ani zaoblení rohů. */
function rectDeckFloor(s: DeckSeg): (x: number, z: number) => number | null {
  const { ux, uz, length } = deckFrame(s.ax, s.az, s.bx, s.bz);
  return (x, z) => {
    const along = (x - s.ax) * ux + (z - s.az) * uz;
    const across = (x - s.ax) * uz - (z - s.az) * ux;
    if (along < -1e-4 || along > length + 1e-4 || Math.abs(across) > s.hw + 1e-4) return null;
    return s.ha + (s.hb - s.ha) * Math.max(0, Math.min(1, along / length));
  };
}

/** Nástupy mostu na Žofíně k vozovce 7649967 a chodníkům 1393111534 a 1393111535. */
function zofinLanding(s: DeckSeg, terrain: Terrain): DeckSeg | null {
  if (s.id === 185761530) {
    if (Math.hypot(s.ax + 575.9, s.az - 876.5) > 0.1) return null;
    const { ux, uz } = deckFrame(s.ax, s.az, s.bx, s.bz);
    const ax = s.ax - 3.7 * ux, az = s.az - 3.7 * uz;
    return { ax, az, bx: s.ax, bz: s.az, ha: terrain.heightAt(ax, az) - BRIDGE_ASPHALT_LIFT - 0.03, hb: s.ha, hw: s.hw, way: s.way, id: s.id };
  }
  const [x, z, bx, bz] = s.id === 1393111532
    ? [-577.5, 872.3, -580.1, 873.35]
    : [-574.2, 880.8, ...zofinSouthToe(s)];
  if (Math.hypot(s.bx - x, s.bz - z) > 0.1) return null;
  const recess = s.id === 1393111532 ? 0.09 : 0.02;
  return { ax: s.bx, az: s.bz, bx, bz, ha: s.hb, hb: terrain.heightAt(bx, bz) - recess, hw: s.hw };
}

/** Pata na ostrově dosedá pod svah. Horní plocha a její kolizní obrys zůstávají shodné. */
function zofinLandingSlab(s: DeckSeg, terrain: Terrain): THREE.BufferGeometry {
  const thickness = 0.18;
  const geo = gradedSlab(s, thickness);
  const pos = geo.getAttribute('position');
  const frame = deckFrame(s.ax, s.az, s.bx, s.bz);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const top = frame.station(x, z) < frame.length / 2 ? s.ha : s.hb;
    if (pos.getY(i) < top - thickness / 2) {
      pos.setY(i, Math.min(pos.getY(i), terrain.heightAt(x, z) - 0.08));
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/** Opora trojúhelníkového klínu vyplňujícího vnější stranu lomu mezi dvěma čely gradedSlab. */
function triangleDeckFloor(ox: number, oz: number, ax: number, az: number, bx: number, bz: number, y: number): (x: number, z: number) => number | null {
  const e1x = ax - ox, e1z = az - oz, e2x = bx - ox, e2z = bz - oz;
  const det = e1x * e2z - e1z * e2x;
  if (Math.abs(det) < 1e-8) return () => null;
  return (x, z) => {
    const dx = x - ox, dz = z - oz;
    const u = (dx * e2z - dz * e2x) / det;
    const v = (e1x * dz - e1z * dx) / det;
    return u >= -1e-4 && v >= -1e-4 && u + v <= 1 + 1e-4 ? y : null;
  };
}

/** Vykreslený trojúhelníkový klín stejného obrysu jako triangleDeckFloor. */
function wedgePrism(ox: number, oz: number, ax: number, az: number, bx: number, bz: number, y: number, thick: number): THREE.BufferGeometry {
  if ((ax - ox) * (bz - oz) - (az - oz) * (bx - ox) > 0) { [ax, bx] = [bx, ax]; [az, bz] = [bz, az]; }
  const b = y - thick;
  const pos = [
    ox, y, oz, ax, y, az, bx, y, bz, // horní líc (+y)
    ox, b, oz, bx, b, bz, ax, b, az, // spodní líc (−y)
    ax, y, az, ax, b, az, bx, b, bz, ax, y, az, bx, b, bz, bx, y, bz, // vnější bok A–B
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  g.setIndex([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  g.computeVertexNormals();
  return g;
}

function gradedSlab(s: DeckSeg, thick: number, ends = true, endCut = 0): THREE.BufferGeometry {
  const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
  const g = box(s.hw * 2, thick, len);
  // Průběžný chodník nepotřebuje příčná čela v každém mapovém uzlu.
  if (!ends) g.setIndex(Array.from(g.index!.array).slice(0, 24));
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const atEnd = p.getZ(i) >= 0;
    p.setY(i, p.getY(i) + (atEnd ? s.hb : s.ha) - thick / 2);
    if (atEnd && endCut) p.setZ(i, p.getZ(i) + p.getX(i) * endCut);
  }
  g.computeVertexNormals();
  return g.rotateY(Math.atan2(s.bx - s.ax, s.bz - s.az)).translate((s.ax + s.bx) / 2, 0, (s.az + s.bz) / 2);
}

/** Hrana desky a vnější parapet mají společný bod. Oba konce se seříznou v jeho ose. */
function joinJiraskuvParapet(stair: DeckSeg, guards: DeckSeg[]) {
  const end = new THREE.Vector2(stair.bx, stair.bz);
  for (const original of guards) {
    const a = new THREE.Vector2(original.ax, original.az);
    const dir = new THREE.Vector2(original.bx, original.bz).sub(a).normalize();
    const along = end.clone().sub(a).dot(dir);
    if (along <= .05 || along > Math.hypot(original.bx - original.ax, original.bz - original.az)) continue;
    if (a.addScaledVector(dir, along).distanceTo(end) > .015) continue;
    const stairDir = new THREE.Vector2(stair.bx - stair.ax, stair.bz - stair.az).normalize();
    if (stairDir.dot(dir) > 0) continue;
    const miter = stairDir.clone().sub(dir);
    const cut = (tangent: THREE.Vector2) => miter.dot(new THREE.Vector2(-tangent.y, tangent.x)) / miter.dot(tangent);
    return {
      original,
      bridge: { ...original, bx: stair.bx, bz: stair.bz, hb: stair.hb },
      bridgeCut: cut(dir),
    };
  }
  return null;
}

function jiraskuvFarParapet(guard: DeckSeg, endCut?: number) {
  return endCut === undefined ? sideWall(guard, 0, 1.1, 0.22, 0, 0.04)
    : gradedSlab({ ...guard, hw: .11, ha: guard.ha + 1.1, hb: guard.hb + 1.1 }, 1.1, true, endCut);
}

// Betonová patka a krycí deska, mezi nimi vodorovná příčka.
// Na fotografii vychází přibližně 16–18 polí na 48m oblouk.
// Předloha: https://commons.wikimedia.org/wiki/File:Praha,_Jirásk%C5%AFv_most_z_Rašínova_nábřeží_(1).jpg
function addJiraskuvParapet(out: THREE.BufferGeometry[], guard: DeckSeg, endCut?: number): void {
  const length = Math.hypot(guard.bx - guard.ax, guard.bz - guard.az);
  if (length < 0.05) return;
  const bar = (s: DeckSeg, top: number, height: number, width: number) => {
    out.push(gradedSlab({ ...s, ha: s.ha + top, hb: s.hb + top, hw: width / 2 }, height, true, s === guard ? endCut : undefined));
  };
  const plinth = 0.23, capBase = 0.93;
  bar(guard, plinth, plinth, 0.23);
  bar(guard, 0.64, 0.12, 0.16);
  bar(guard, 1.1, 1.1 - capBase, 0.27);
  const posts = Math.max(1, Math.round(length / 2.8));
  const half = Math.min(0.14 / length, 0.23 / posts);
  for (let i = 0; i < posts; i++) {
    const t = (i + 0.5) / posts;
    bar(subSeg(guard, t - half, t + half), capBase, capBase - plinth, 0.21);
  }
}

/** Společné řezy v lomech obou smíchovských ramp. Asfalt tvoří přímo horní
 * líc, takže se pod ním nekříží dvě různě triangulované plochy. */
function jiraskuvRamp(p: ArrayLike<number>, heights: number[], hw: number, street: number,
  terrain: Terrain, thick: number, deck: THREE.BufferGeometry[], asphalt: THREE.BufferGeometry[]) {
  const n = heights.length, up = [0, 1, 0], down = [0, -1, 0];
  const rows = heights.map((h, i) => {
    const [nx, nz] = bankNormal(p, i, n);
    return Array.from({ length: 11 }, (_, j) => {
      const o = hw * (j / 5 - 1), x = p[2*i] + nx * o, z = p[2*i+1] + nz * o;
      return [x, i === street ? terrain.heightAt(x, z) + carriageLift('secondary') : h + 0.04, z];
    });
  });
  // Ulice končí kolmo ke své ose, která se v uzlu láme. Na vnější
  // polovině proto zůstává mezi řezy odkrytá zem. Směr přilehlých ulic
  // 27122524 a 555781232 z t_-2_2.bin (© přispěvatelé OSM, ODbL).
  const [dx, dz] = street === 0 ? [1.9, -3.7] : [-2.8, -0.7];
  const length = Math.hypot(dx, dz);
  const lip = street === 0 ? rows[street].slice(5) : rows[street].slice(0, 6).reverse();
  const road = lip.map((_, j) => {
    const o = j * (street === 0 ? 4.75 : -hw) / 5;
    const x = p[2*street] + dz * o / length, z = p[2*street+1] - dx * o / length;
    return [x, terrain.heightAt(x, z) + carriageLift('secondary'), z];
  });
  // Začni od širokého konce. V ose se oba okraje setkají, takže
  // poslední čtyřúhelník má jen první trojúhelník.
  const wedge = strip(lip.reverse(), road.reverse(), lip.map(() => up));
  wedge.setIndex(Array.from(wedge.index!.array).slice(0, -3));
  asphalt.push(wedge);
  const bottom = (a: number[]) => [a[0], a[1] - thick, a[2]];
  const wall = (edge: number[][], sign: number) => {
    const normals = edge.map((_, i) => {
      const a = edge[Math.max(0, i-1)], b = edge[Math.min(edge.length-1, i+1)];
      const dx = b[0]-a[0], dz = b[2]-a[2], len = Math.hypot(dx, dz) || 1;
      return [sign * dz / len, 0, -sign * dx / len];
    });
    deck.push(strip(edge, edge.map(bottom), normals));
  };
  for (let i = 1; i < n; i++) {
    const a = rows[i-1], b = rows[i];
    // V příčném sklonu rozděl i podélně, aby úhlopříčka nezvedla osu.
    const count = i === street || i-1 === street ? 4 : 1;
    let prev = a;
    for (let k = 1; k <= count; k++) {
      const next = k === count ? b : a.map((v, j) => v.map((c, d) => c + (b[j][d]-c)*k/count));
      asphalt.push(strip(prev, next, next.map(() => up)));
      prev = next;
    }
  }
  for (const j of [0, 10]) wall(rows.map(r => r[j]), j ? 1 : -1);
  wall(rows[0], 1);
  wall(rows[n-1], -1);
  deck.push(strip(rows.map(r => bottom(r[0])), rows.map(r => bottom(r[10])), rows.map(() => down)));
}

/** Deska nájezdu sdílí v mapových uzlech stejné řezy jako její asfalt. */
function hlavkuvRampSlab(seg: DeckSeg, depth: number, roadHalfWidth: number, first: boolean): THREE.BufferGeometry {
  const left = joinedParapet(seg, 0, 1, -seg.hw), right = joinedParapet(seg, 0, 1, seg.hw);
  const geom = box(2, depth, 1), pos = geom.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const edge = pos.getX(i) < 0 ? left : right, end = pos.getZ(i) > 0;
    pos.setXYZ(i, end ? edge.bx : edge.ax, (end ? seg.hb : seg.ha) + pos.getY(i) - depth / 2, end ? edge.bz : edge.az);
  }
  // Čelo spodního konce zůstane, ostatní řezy se stýkají pod asfaltem.
  const idx = geom.index!.array;
  geom.setIndex(Array.from(idx).filter((_, i) => i < 12 || i >= 18 && i < 24 || first && i >= 30));
  geom.computeVertexNormals();
  const shoulder = (outside: DeckSeg, offset: number, side: number) => {
    const inside = joinedParapet(seg, 0, 1, offset);
    const edge = (s: DeckSeg) => [[s.ax, s.ha, s.az], [s.bx, s.hb, s.bz]];
    const [a, b] = side < 0 ? [outside, inside] : [inside, outside];
    return strip(edge(a), edge(b), [[0, 1, 0], [0, 1, 0]]);
  };
  return mergeGeos([geom, shoulder(left, -roadHalfWidth, -1), shoulder(right, roadHalfWidth, 1)]);
}

function hlavkuvAsphaltSection(seg: DeckSeg) {
  const { ux, uz, length, station } = deckFrame(seg.ax, seg.az, seg.bx, seg.bz);
  const corners: Pair[] = [[-.15, -seg.hw], [length + .15, -seg.hw], [length + .15, seg.hw], [-.15, seg.hw]]
    .map(([along, off]) => [seg.ax + ux * along + uz * off, seg.az + uz * along - ux * off]);
  const height = (x: number, z: number) =>
    THREE.MathUtils.lerp(seg.ha, seg.hb, (station(x, z) + .15) / (length + .30)) + BRIDGE_ASPHALT_LIFT;
  return { corners, height };
}

function deckTopFaces(geo: THREE.BufferGeometry): DeckSurface[] {
  const positions = geo.getAttribute('position'), normals = geo.getAttribute('normal'), index = geo.getIndex()!;
  const faces: DeckSurface[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (!ids.every(id => normals.getY(id) > .65)) continue;
    const [a, b, c] = ids.map(id => new THREE.Vector3().fromBufferAttribute(positions, id));
    const plane = new THREE.Plane().setFromCoplanarPoints(a, b, c);
    if (plane.normal.y < .65) continue;
    faces.push({ corners: [[a.x, a.z], [b.x, b.z], [c.x, c.z]],
      height: (x, z) => -(plane.normal.x * x + plane.normal.z * z + plane.constant) / plane.normal.y });
  }
  return faces;
}

function hlavkuvSurface(road: Pair[], patch: Pair[], height: (x: number, z: number) => number, flatLighting = false) {
  return clipping.intersection([road], [patch]).map(([ring]) => {
    const points = ring.slice(0, -1).map(([x, z]) => new THREE.Vector3(x, height(x, z), z));
    const indices: number[] = [];
    for (let i = 1; i + 1 < points.length; i++) indices.push(0, i + 1, i);
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    geometry.setIndex(indices);
    if (flatLighting) geometry.setAttribute('normal', new THREE.Float32BufferAttribute(points.flatMap(() => [0, 1, 0]), 3));
    else geometry.computeVertexNormals();
    return geometry;
  });
}

function segmentBox(s: DeckSeg, thick: number, _off: number): THREE.BufferGeometry {
  // deska jako kvádr podél úsečky se sklonem
  const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
  const g = box(s.hw * 2, thick, len + 0.6);
  const ang = Math.atan2(s.bx - s.ax, s.bz - s.az);
  const pitch = Math.atan2(s.hb - s.ha, len);
  g.rotateX(-pitch);
  g.rotateY(ang);
  g.translate((s.ax + s.bx) / 2, (s.ha + s.hb) / 2 - thick / 2, (s.az + s.bz) / 2);
  return g;
}

/** Obnažený spodní líc běžného trámového pole; podhled i vozovka zůstávají v dávce bridges. */
function segmentSoffit(s: DeckSeg, thick: number): THREE.BufferGeometry {
  const len = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1, ux = (s.bx - s.ax) / len, uz = (s.bz - s.az) / len;
  const row = (t: number, side: number) => {
    const y = s.ha + (s.hb - s.ha) * t - thick - 0.025;
    return [s.ax + (s.bx - s.ax) * t + uz * s.hw * side, y,
      s.az + (s.bz - s.az) * t - ux * s.hw * side];
  };
  const down: number[][] = [[0, -1, 0], [0, -1, 0]];
  return strip([row(0, 1), row(1, 1)], [row(0, -1), row(1, -1)], down);
}

/** Deska pod schody kopíruje sklon. Nášlapy a podstupnice vzniknou bez skrytých stěn kvádrů. */
function addStairSurface(slab: THREE.BufferGeometry[], treadsGeo: THREE.BufferGeometry[], seg: DeckSeg, depth = 1.4, treadDepth?: number, maxRise?: number): void {
  const length = Math.hypot(seg.bx - seg.ax, seg.bz - seg.az);
  if (length < 1e-6) return;
  const ux = (seg.bx - seg.ax) / length, uz = (seg.bz - seg.az) / length;
  const row = (x: number, z: number, h: number, side: number) =>
    [x + uz * seg.hw * side, h, z - ux * seg.hw * side];
  const ascending = seg.hb >= seg.ha;
  const treads = stairTreads(seg, treadDepth, maxRise);
  const rise = Math.abs(seg.hb - seg.ha) / treads.length;
  slab.push(gradedSlab({ ...seg, ha: seg.ha - 0.01, hb: seg.hb - 0.01 }, depth));
  for (const tread of treads) {
    const top = tread.ha;
    const start = ascending ? [tread.ax, tread.az] : [tread.bx, tread.bz];
    const [x, z] = start;
    treadsGeo.push(strip([row(tread.ax, tread.az, top, -1), row(tread.bx, tread.bz, top, -1)],
      [row(tread.ax, tread.az, top, 1), row(tread.bx, tread.bz, top, 1)], [[0, 1, 0], [0, 1, 0]]));
    if (rise > 0) {
      const normal = ascending ? [-ux, 0, -uz] : [ux, 0, uz];
      treadsGeo.push(strip([row(x, z, top - rise, -1), row(x, z, top, -1)],
        [row(x, z, top - rise, 1), row(x, z, top, 1)], [normal, normal]));
    }
  }
}

interface RoadEndProfile { ux: number; uz: number; height(x: number, z: number): number | null }

/** Lom osy, který je na rovném konci dílu vidět (2° až 60°). */
function turns(s: DeckSeg, vx?: number, vz?: number): boolean {
  if (vx === undefined) return false;
  const { ux, uz } = deckFrame(s.ax, s.az, s.bx, s.bz), cos = ux * vx + uz * vz!;
  return cos < .9994 && cos > .5;
}

const bentAt = (s: DeckSeg): boolean => turns(s, s.joinPrevUx, s.joinPrevUz) || turns(s, s.joinNextUx, s.joinNextUz);

/**
 * `joinedParapet` s pokosem jen na koncích s lomem; druhý konec zůstane rovný jako u sousedního dílu,
 * prodloužený o `over`.
 */
export function mitredSpan(seg: DeckSeg, from: number, to: number, off: number, over: number): DeckSeg {
  const prev = turns(seg, seg.joinPrevUx, seg.joinPrevUz), next = turns(seg, seg.joinNextUx, seg.joinNextUz);
  const edge = joinedParapet({ ...seg,
    joinPrevUx: prev ? seg.joinPrevUx : undefined, joinPrevUz: prev ? seg.joinPrevUz : undefined,
    joinNextUx: next ? seg.joinNextUx : undefined, joinNextUz: next ? seg.joinNextUz : undefined }, from, to, off);
  const { ux, uz, length } = deckFrame(seg.ax, seg.az, seg.bx, seg.bz), rise = (seg.hb - seg.ha) / length * over;
  if (from > 0 || !prev) { edge.ax -= ux * over; edge.az -= uz * over; edge.ha -= rise; }
  if (to < 1 || !next) { edge.bx += ux * over; edge.bz += uz * over; edge.hb += rise; }
  return edge;
}

/** Deska se společným řezem v lomu; jinak stejný kvádr jako `segmentBox`. */
function mitredSlab(s: DeckSeg, thick: number): THREE.BufferGeometry {
  const face = (off: number) => { const e = mitredSpan(s, 0, 1, off, .3); return { ...e, ha: e.ha - thick, hb: e.hb - thick }; };
  return joinedWall(face(-s.hw), face(s.hw), s.hw, thick);
}

/**
 * Sousední díly mohou v lomu ležet o pár centimetrů výš než druhý (zdvih nad terénem); svislý lem v řezu
 * nedovolí, aby řidič pod horním dílem viděl desku.
 */
function asphaltLips(s: DeckSeg, up: number): THREE.BufferGeometry[] {
  const lips: THREE.BufferGeometry[] = [];
  const left = mitredSpan(s, 0, 1, -s.hw, 0), right = mitredSpan(s, 0, 1, s.hw, 0);
  const add = (a: number[], b: number[]) => {
    const down = (p: number[]) => [p[0], p[1] - .12, p[2]], n = [0, 1, 0];
    lips.push(strip([a, down(a)], [b, down(b)], [n, n]), strip([b, down(b)], [a, down(a)], [n, n]));
  };
  if (turns(s, s.joinPrevUx, s.joinPrevUz)) add([left.ax, left.ha + up, left.az], [right.ax, right.ha + up, right.az]);
  if (turns(s, s.joinNextUx, s.joinNextUz)) add([left.bx, left.hb + up, left.bz], [right.bx, right.hb + up, right.bz]);
  return lips;
}

/** Stejný příčný řez v lomu pro asfalt i jeho značení. */
function joinedTopStrip(seg: DeckSeg, from: number, to: number, off: number, width: number, up: number, over?: number): THREE.BufferGeometry {
  // s `over` jde o společnou opravu lomů (`mitredSpan`), bez něj o sjezdy v `JOINTED_LINKS`
  const edge = (o: number) => over === undefined ? joinedParapet(seg, from, to, o) : mitredSpan(seg, from, to, o, over);
  const left = edge(off - width / 2), right = edge(off + width / 2);
  return strip([[left.ax, left.ha + up, left.az], [left.bx, left.hb + up, left.bz]],
    [[right.ax, right.ha + up, right.az], [right.bx, right.hb + up, right.bz]], [[0, 1, 0], [0, 1, 0]]);
}

/** vodorovný pás podél úsečky (vozovka, kolejnice) ve výšce `up` nad deskou: jen horní plocha, 2 trojúhelníky */
function topStrip(s: DeckSeg, off: number, w: number, up: number, heightAt?: (x: number, z: number) => number | null, overlap = 0.15, end?: RoadEndProfile): THREE.BufferGeometry {
  const dx = s.bx - s.ax, dz = s.bz - s.az, len = Math.hypot(dx, dz) || 1, ux = dx / len, uz = dz / len;
  const row = (x: number, z: number, y: number, e: number, o: number) => {
    const px = x + ux * e + uz * o, pz = z + uz * e - ux * o;
    return [px, (heightAt?.(px, pz) ?? y) + up, pz];
  };
  if (!end) {
    const pts = [off - w / 2, off + w / 2].flatMap(o => [row(s.ax, s.az, s.ha, -overlap, o), row(s.bx, s.bz, s.hb, overlap, o)]);
    const up3 = [0, 1, 0];
    return strip([pts[0], pts[1]], [pts[2], pts[3]], [up3, up3]);
  }
  // Před zkrouceným polem má poslední pás společný řez v celé šířce, včetně osy.
  const offsets = Array.from({ length: VLTAVSKA_END_COLUMNS + 1 }, (_, i) => off + w * (i / VLTAVSKA_END_COLUMNS - 0.5));
  const edge = offsets.map(o => {
    const x = s.bx + end.uz * o, z = s.bz - end.ux * o;
    return [x, (end.height(x, z) ?? s.hb) + up, z];
  });
  return strip(offsets.map(o => row(s.ax, s.az, s.ha, -overlap, o)), edge, offsets.map(() => [0, 1, 0]));
}

/** pás hlavy kolejnice označený pro rozšíření v Ultra; `o` = odsazení středu od osy koleje */
function railStrip(g: THREE.BufferGeometry, o: number): THREE.BufferGeometry {
  g.userData.rail = { side: o < 0 ? -1 : 1, off: [Math.abs(o), Math.abs(o)] } satisfies RailTag;
  return g;
}

/** Nejdelší dopočtený nájezd mostu, jehož volný konec leží nad vodou (m). */
const LONGEST_APPROACH = 60;
const STVANICE_RAMP_DECKS = new Set([115327088, 1080841062, 144074228, 262418373]);
const OPEN_BRIDGE_RAILS = new Set([...vytonWalks, ...handrailLitWalks, ...STVANICE_RAMP_DECKS,
  HLAVKUV_WALK, HLAVKUV_RAMP, 1080841066, 142816858, 1242538699,
  476970516, 102252345, 38254384, 48056114, 475918302, 38104801, 904269245]);

/**
 * Tlumené noční světlo paluby pro Trojskou lávku přes `lampLight` (bez viditelných stožárů a koulí).
 * Elipsovitý vějíř kopíruje osu mostovky, aby osvětlil palubu, zábradlí i chodce, ne řeku ani park vedle.
 */
function footbridgeLights(s: DeckSeg) {
  const dx = s.bx - s.ax, dz = s.bz - s.az, len = Math.hypot(dx, dz);
  if (len < 0.5) return [];
  const ux = dx / len, uz = dz / len, across = s.hw + 0.8, along = 12, h = 3.5;
  const fan = new Float32Array(RAYS);
  for (let i = 0; i < RAYS; i++) {
    const a = (i / RAYS) * Math.PI * 2, rx = Math.sin(a), rz = Math.cos(a);
    const par = ux * rx + uz * rz, perp = -uz * rx + ux * rz;
    fan[i] = 1 / Math.hypot(perp / across, par / along);
  }
  const n = Math.max(1, Math.round(len / 10));
  return Array.from({ length: n }, (_, i) => {
    const t = (i + 0.5) / n;
    return { x: s.ax + dx * t, z: s.az + dz * t, y: s.ha + (s.hb - s.ha) * t, h, power: 0.34, fan, color: [1.0, 0.86, 0.66] as const };
  });
}

function addOpenBridgeRail(out: THREE.BufferGeometry[], seg: DeckSeg, offset: number, spacing = 1.8, endPosts = false): void {
  const { ax, az, bx, bz, ha, hb } = seg;
  const length = Math.hypot(bx - ax, bz - az);
  if (length < 1e-6) return;
  const nx = (bz - az) / length * offset, nz = (ax - bx) / length * offset;
  for (const height of [0.48, 0.94]) {
    // Na strmých schodech by natočení celé tyče odsunulo její konec od sloupku.
    if (endPosts) out.push(gradedSlab({ ...seg, ax: ax + nx, az: az + nz, bx: bx + nx, bz: bz + nz,
      ha: ha + height + 0.06, hb: hb + height + 0.06, hw: 0.03 }, 0.06));
    else out.push(sideWall(seg, offset, 0.06, 0.06, height, 0.03));
  }
  const posts = Math.max(1, Math.ceil(length / spacing));
  for (let i = 0; i < posts + Number(endPosts); i++) {
    const t = (i + (endPosts ? 0 : 0.5)) / posts;
    out.push(box(0.055, 0.97, 0.055)
      .translate(ax + (bx - ax) * t + nx, ha + (hb - ha) * t + 0.485, az + (bz - az) * t + nz));
  }
}

/** Sokl na Čertovce má sražená čela; na konci nepřesahuje přes dlažbu. */
function certovkaParapet(s: DeckSeg, offset: number, height: number, width: number): THREE.BufferGeometry {
  const half = width / 2, length = Math.hypot(s.bx - s.ax, s.bz - s.az) / 2, bevel = 0.08;
  const outline = new THREE.Shape([
    new THREE.Vector2(-half + bevel, -length), new THREE.Vector2(half - bevel, -length),
    new THREE.Vector2(half, -length + bevel), new THREE.Vector2(half, length - bevel),
    new THREE.Vector2(half - bevel, length), new THREE.Vector2(-half + bevel, length),
    new THREE.Vector2(-half, length - bevel), new THREE.Vector2(-half, -length + bevel),
  ]);
  return new THREE.ExtrudeGeometry(outline, { depth: height, bevelEnabled: false })
    .rotateX(-Math.PI / 2)
    .translate(offset, 0, 0)
    .rotateX(-Math.atan2(s.hb - s.ha, length * 2))
    .rotateY(Math.atan2(s.bx - s.ax, s.bz - s.az))
    .translate((s.ax + s.bx) / 2, (s.ha + s.hb) / 2, (s.az + s.bz) / 2);
}

// Vratná pěší rampa vedle severovýchodního sjezdu. ŠJů, „Severní předmostí Hlávkova mostu,
// rampa do podchodu.jpg“ (Wikimedia Commons): nízká betonová zídka a jedno široké madlo.
const VLTAVSKA_SWITCHBACK = new Set([142816864, 144074230]);
const VLTAVSKA_CONCRETE = new THREE.Color('#a9a69c');
const VLTAVSKA_HANDRAIL = new THREE.Color('#8a9698');

/** Jen kresba. Výšku kolizního parapetu určuje stejný postup jako před úpravou. */
export function addVltavskaRampRail(out: THREE.BufferGeometry[], seg: DeckSeg, from: number, to: number, offset: number): void {
  const edge = joinedParapet(seg, from, to, offset);
  const length = Math.hypot(edge.bx - edge.ax, edge.bz - edge.az);
  if (length < 1e-6) return;
  const curbTop = 0.62, railBottom = 0.88, railTop = 1;
  out.push(tinted(gradedSlab({ ...edge, ha: edge.ha + curbTop, hb: edge.hb + curbTop, hw: 0.09 }, curbTop), VLTAVSKA_CONCRETE));
  out.push(tinted(gradedSlab({ ...edge, ha: edge.ha + railTop, hb: edge.hb + railTop, hw: 0.055 }, railTop - railBottom), VLTAVSKA_HANDRAIL));
  const posts = Math.ceil(length / 2.8);
  for (let i = 0; i < posts; i++) {
    const at = subSeg(edge, (i + 0.5) / posts, (i + 0.5) / posts);
    out.push(tinted(box(0.055, railBottom - curbTop + 0.02, 0.055)
      .translate(at.ax, at.ha + (curbTop + railBottom) / 2, at.az), VLTAVSKA_HANDRAIL));
  }
}

const VLTAVSKA_PAVING = new THREE.Color('#b2a999');

/** Dlážděná spojka má po stranách plynulé napojení na okolní povrch místo svislého čela. */
function vltavskaWalkPaving(s: DeckSeg, ground: (x: number, z: number) => number): THREE.BufferGeometry[] {
  const { ux, uz, length } = deckFrame(s.ax, s.az, s.bx, s.bz);
  const rows = [0, 0.25, 0.5, 0.75, 1, 1 + 0.14 / length].map(t => {
    const center = s.ha + (s.hb - s.ha) * Math.min(1, t) + 0.006;
    return [-s.hw - 0.65, -s.hw, s.hw, s.hw + 0.65].map(offset => {
      const x = s.ax + (s.bx - s.ax) * t + uz * offset;
      const z = s.az + (s.bz - s.az) * t - ux * offset;
      return [x, Math.abs(offset) <= s.hw ? center : Math.min(center, ground(x, z) + 0.01), z];
    });
  });
  return rows.slice(1).map((row, i) => tinted(strip(rows[i], row, row.map(() => [0, 1, 0])), VLTAVSKA_PAVING));
}

const VLTAVSKA_TILES = new THREE.Color('#7d6257');
const VLTAVSKA_COPING = new THREE.Color('#beb8ab');

function tintVltavskaTiles(geometry: THREE.BufferGeometry, deck: THREE.Color): void {
  tinted(geometry, deck);
  const { color, normal } = geometry.attributes;
  for (let i = 0; i < normal.count; i++) {
    if (normal.getY(i) > 0.7) color.setXYZ(i, VLTAVSKA_TILES.r, VLTAVSKA_TILES.g, VLTAVSKA_TILES.b);
  }
}

/** Betonové čelo s římsou sousedního sjezdu na snímku ŠJů. Kolizní hrana je původní. */
function addVltavskaRoadParapet(out: THREE.BufferGeometry[], seg: DeckSeg, from: number, to: number, offset: number): void {
  addVltavskaParapetSection(out, joinedParapet(seg, from, to, offset));
}

function addVltavskaParapetSection(out: THREE.BufferGeometry[], edge: DeckSeg, ends = true): void {
  const coping = 0.13;
  out.push(tinted(gradedSlab({ ...edge, ha: edge.ha + 1 - coping, hb: edge.hb + 1 - coping, hw: 0.09 }, 1 - coping, ends), VLTAVSKA_CONCRETE));
  out.push(tinted(gradedSlab({ ...edge, ha: edge.ha + 1, hb: edge.hb + 1, hw: 0.14 }, coping, ends), VLTAVSKA_COPING));
}

/** Obě strany parapetu sdílejí v oblouku průsečík odsazených hran.
 * Vyříznuté konce uvnitř úseku zůstávají kolmé k ose. */
export function joinedParapet(seg: DeckSeg, from: number, to: number, off: number): DeckSeg {
  const s = subSeg(seg, from, to);
  const { ux, uz } = deckFrame(seg.ax, seg.az, seg.bx, seg.bz);
  const shift = (vx = ux, vz = uz) => {
    const k = off / Math.max(1, 1 + ux * vx + uz * vz);
    return [(uz + vz) * k, -(ux + vx) * k];
  };
  const [ax, az] = from === 0 ? shift(seg.joinPrevUx, seg.joinPrevUz) : shift();
  const [bx, bz] = to === 1 ? shift(seg.joinNextUx, seg.joinNextUz) : shift();
  return { ...s, ax: s.ax + ax, az: s.az + az, bx: s.bx + bx, bz: s.bz + bz };
}

/** Kolize zábradlí jen tam, kde je za hranou desky pád přes 20 cm, tedy výš než obrubník (po půlmetrových dílech). */
function dropGuards(s: DeckSeg, off: number, side: 1 | -1, terrain: { heightAt(x: number, z: number): number }) {
  const { ux, uz } = deckFrame(s.ax, s.az, s.bx, s.bz), out = off + side * .6;
  const lerp = (p: number, q: number, t: number) => p + (q - p) * t;
  const n = Math.max(1, Math.ceil(Math.hypot(s.bx - s.ax, s.bz - s.az) / .5));
  return Array.from({ length: n }, (_, k) => k).filter((k) => {
    const t = (k + .5) / n;
    return lerp(s.ha, s.hb, t) - terrain.heightAt(lerp(s.ax, s.bx, t) + uz * out, lerp(s.az, s.bz, t) - ux * out) > .2;
  }).map((k) => {
    const a = k / n, b = (k + 1) / n, ha = lerp(s.ha, s.hb, a), hb = lerp(s.ha, s.hb, b);
    return { ax: lerp(s.ax, s.bx, a) + uz * off, az: lerp(s.az, s.bz, a) - ux * off, bx: lerp(s.ax, s.bx, b) + uz * off, bz: lerp(s.az, s.bz, b) - ux * off,
      base: ha, endBase: hb, top: ha + 1, topB: hb + 1, deckGuard: true as const, id: -1 };
  });
}

/** Parapet používá na obou koncích hotové rohy obou líců. */
function joinedWall(negative: DeckSeg, positive: DeckSeg, halfWidth = .04, height = 1): THREE.BufferGeometry {
  const wall = box(halfWidth * 2, height, 1), pos = wall.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const edge = pos.getX(i) > 0 ? positive : negative, end = pos.getZ(i) > 0;
    pos.setXYZ(i, end ? edge.bx : edge.ax, (end ? edge.hb : edge.ha) + pos.getY(i) + height / 2, end ? edge.bz : edge.az);
  }
  wall.computeVertexNormals();
  return wall;
}

/** zeď podél úsečky: odsazení od osy, výška, tloušťka a výška spodní hrany nad deskou */
function sideWall(s: DeckSeg, off: number, h: number, w: number, base = 0, overlap = 0.3): THREE.BufferGeometry {
  const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
  const g = box(w, h, len + overlap);
  const ang = Math.atan2(s.bx - s.ax, s.bz - s.az);
  const pitch = Math.atan2(s.hb - s.ha, len);
  g.translate(off, base + h / 2, 0);
  g.rotateX(-pitch);
  g.rotateY(ang);
  g.translate((s.ax + s.bx) / 2, (s.ha + s.hb) / 2, (s.az + s.bz) / 2);
  return g;
}

/** jednoduché sloučení (všechny geometrie mají position/normal/uv a index) */
export function mergeGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let vCount = 0, iCount = 0;
  const prepared = geos.map((g) => {
    const gg = g.index ? g : (() => { const idx: number[] = []; for (let i = 0; i < g.attributes.position.count; i++) idx.push(i); g.setIndex(idx); return g; })();
    vCount += gg.attributes.position.count;
    iCount += gg.index!.count;
    return gg;
  });
  const pos = new Float32Array(vCount * 3), nor = new Float32Array(vCount * 3);
  const withColor = prepared.every((g) => g.attributes.color);
  const col = withColor ? new Float32Array(vCount * 3) : null;
  const idx = new Uint32Array(iCount);
  let vo = 0, io = 0;
  for (const g of prepared) {
    pos.set(g.attributes.position.array as Float32Array, vo * 3);
    if (g.attributes.normal) nor.set(g.attributes.normal.array as Float32Array, vo * 3);
    if (col) col.set(g.attributes.color.array as Float32Array, vo * 3);
    const gi = g.index!.array;
    for (let i = 0; i < gi.length; i++) idx[io + i] = gi[i] + vo;
    vo += g.attributes.position.count;
    io += gi.length;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.boundingSphere = boundingSphereOf(pos);
  return out;
}

/** Obalový kvádr vrcholů (x, y, z po trojicích) do `out` = [min, max]; bez přístupu po vrcholech přes atribut. */
function extent(a: ArrayLike<number>, out: number[]): number[] {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < a.length; i += 3) {
    const x = a[i], y = a[i + 1], z = a[i + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  out[0] = x0; out[1] = y0; out[2] = z0; out[3] = x1; out[4] = y1; out[5] = z1;
  return out;
}

/** Totéž jako `computeBoundingSphere`, jen přímo nad polem pozic. */
function boundingSphereOf(a: Float32Array): THREE.Sphere {
  const b = extent(a, []), empty = !(b[3] >= b[0]);
  const cx = empty ? 0 : (b[0] + b[3]) * 0.5, cy = empty ? 0 : (b[1] + b[4]) * 0.5, cz = empty ? 0 : (b[2] + b[5]) * 0.5;
  let radius = 0;
  for (let i = 0; i < a.length; i += 3) {
    const x = cx - a[i], y = cy - a[i + 1], z = cz - a[i + 2];
    const d = x * x + y * y + z * z;
    if (d > radius) radius = d;
  }
  return new THREE.Sphere(new THREE.Vector3(cx, cy, cz), Math.sqrt(radius));
}
