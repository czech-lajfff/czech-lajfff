import { rampApproach } from '../world/strakonickaRamp';
import { upperWays, lowerWays, lowerProfile, upperHeight, slabDepth } from '../world/strakonicka';
// Geometrie silnic dlaždice (běží ve workeru světa, bez three.js): vozovky, chodníky s obrubníky, pěší cesty,
// tramvajové pásy, přechody a stopčáry jako pásy těsně nad terénem. Vodorovné značení kreslí shader
// (src/roads/RoadMeshes.ts) podle atributů aRoad = (příčná poloha u, podélná v, polovina šířky, kód) a aMask.
// Výstup je rozdělený na 4 kvadranty dlaždice (250 m) kvůli cullingu na vzdálenost.
import { apron } from './pedestrianApron';
import { floorCechSett, edgeOutsideCechMouth, outsideCechMouth, paintCechSett, sinkCechWalls } from './cechSett';
import { coversLowerRoad, outsideLowerRoad, RASIN_PROMENADE_ACCESS } from '../world/masarykLowerRoad';
import { onPalackehoApron, palackehoApronRoadHalf, PALACKEHO_APRON, PALACKEHO_FRAME } from '../world/palackehoLayout';
import { lerp, pointInRing, simplifyLine } from '../core/util';
import { besideRoads, clipLine, crossingSpan, endsOnWalk, offRoads, pedestrianEnds, type CrossingWay, type Lane } from './crossingSpan';
import { stefanikQuads, type SurfacePaint } from '../world/stefanikRoadSurface';
import { CASTLE_STAIR_WAY, buildCastleStairs, castlePath, castleWallFaces } from '../world/castleStairs';
import { buildNusleStairs, nusleFaces, nusleTileSpan, NUSLE_STAIR_WAY, type StairFace } from '../world/nusleStairs';
import { curbJoinOverlay, KOMUNARDU_CURB_WAY } from './curbJoin';
import { cechApproaches } from '../world/historicBridgeLayout';
import type { Footing } from '../world/footing';
import { sampleHeight, surfaceHeight } from '../world/heightfield';
import { mosaicPlatform, mosaicWalk } from './sidewalkMosaic';
import { besideTrack, openTrack, pairBreaks, pairCandidates } from './trackPairs';
import platforms from '../data/tram-platforms.json';
import { addRailPlatforms } from './railPlatforms';
import { inRailYard } from './railYards';
import painted from '../data/paintedRails.json';
import { curveTracks } from './trackCurves';
import { boardingProfile, bounds, cross, edgeProfile, intersects, offsetEdge, partition, pointsOf, triangulate,
  parallelOffsets, type Bounds, type PlatformProfile, type PlatformRec, type Point } from './platformProfile';
import { laneBits, type LaneProfile, type RoadArrow } from './lanePaint';
import { WAY } from '../data/roadCodec.mjs';
import { laneOffset } from './trafficLogic';
import { joinPortal } from '../world/shortUnderpasses';
import { streetFill } from './streetFill';
import { inStreetCut, streetNear } from '../world/streetCut';
import { digPath, ownHeight, STEFANIK_WALK, stefanikWalkRamp, STREET_LEVELS } from '../world/streetLevels';
import { portalWalks } from '../world/vysehradStreet';
import { cutFloor, cutSkirt, tunnelQuay } from './cutSkirt';
import { BANK_CAP, BANK_FOOT, BANK_RISE, bankPieces, inStrip, streetStrips, type BankPiece, walkQuad } from './bankWall';
import { isCurved } from './trackCurve';
import { islandOnPhoto } from '../data/stopIslands';
import { besidePlatform, gapIsland, ISLAND_MAX, clearOfTracks, SIDEWALK_MIN_W, SIDEWALK_W, STOP_NEAR, stopReach, TrackAxes, walkSpan, type WalkSpan, PLATFORM_GAUGE } from './walkGauge';
import { clipWalk, walkCorners, type WalkCorner } from './walkCorner';
import { UJEZD_STREET, ujezdStation } from '../world/ujezdCut';
import { KAMPA_CROSSING, kampaCuts, kampaWallCut } from './kampaApproach';
import { MALOVANKA_PLATES, plateGrid, plateSurface } from './malovankaPlates';
import { carriageLift, CROSSING_LIFT, FOOTWAY_LIFT, PEDESTRIAN_LIFT, roadRank, SIDEWALK_LIFT } from './surfaceLevels';
export { carriageLift } from './surfaceLevels';
import type { RoadRec, RailRec, TerrainData } from '../data/types';
import { seifertovaArea, seifertovaLevel, seifertovaRails } from '../world/seifertovaViaduct';
import { negrelliDeck } from '../world/negrelliViaduct';
import { noveSpojeniArea, noveSpojeniLevel, noveSpojeniRails } from '../world/noveSpojeniViaduct';

export interface WayAttr { cls: string; lanes: number; w: number; flags: number; surf: number; paint?: LaneProfile }
/** `to` = protější cesta v křižovatce (v uzlu dvou cest netřeba) */
export interface WayJoin { id: number; dx: number; dz: number; to?: number }
export interface StopLine { x: number; z: number; h: number; u0: number; u1: number; /** řadič křižovatky (SignalStop) */ ctrl?: number }
/** přechod v uzlu silnice: h = směr silnice, w = šířka vozovky */
export interface CrossingPt { x: number; z: number; h: number; w: number }
export interface RoadTileInput {
  cech?: ((x: number, z: number) => number | null) & { roadAt?: (x: number, z: number) => boolean | null };
  rect: { minX: number; minZ: number; maxX: number; maxZ: number };
  roads: RoadRec[];
  rails: RailRec[];
  /** celé mostní koleje z base.bin: koleje na desce se kreslí po celé ose, ne po kusech z dlaždice */
  bridgeRails?: readonly RailRec[];
  /** koleje sousedních dlaždic (nekreslí se, jen omezují chodníky přesahující hranici) */
  edgeRails?: readonly RailRec[];
  way: (id: number) => WayAttr | undefined;
  /** křižovatky silnic pro auta: klíč souřadnic (coordKey) → cesty v uzlu (OSM id, šířka vozovky) */
  junctions: Map<number, { id: number; w: number }[]>;
  /** uzly, kde na sebe navazují právě dvě stejně široké vozovky: směr každé z nich od uzlu (jednotkový vektor) */
  joins?: Map<number, WayJoin[]>;
  crossings: CrossingPt[];
  /** cesty přechodů podle silničního grafu (konce u obrubníku, přechody přes hranici dlaždice) */
  crossingWays?: ReadonlyMap<number, CrossingWay>;
  stops: StopLine[];
  /** čáry, které se nekreslí (`crossedStopLine` i přes hranice dlaždic); bez nich se vybírá jen mezi `stops` */
  hiddenStops?: ReadonlySet<StopLine>;
  arrows?: RoadArrow[];
  height: (x: number, z: number) => number;
  /**
   * mřížka terénu (roh a buňka): pásy se rozdělí podle jejích trojúhelníků, aby povrch silnic sledoval terén i mezi
   * vzorky a terén jimi neprorůstal (#211); bez mřížky se nedělí
   */
  /** výška cesty nebo koleje, která neleží na terénu (nábřeží, world/streetLevels.ts) */
  street?: (id: number) => ((x: number, z: number) => number) | undefined;
  /** Výplň u mostovky se ořezává spolu s horními pásy, opěrné stěny zůstávají dole. */
  deckFill?: (rect: Bounds, quadrant: number) => Buf | undefined;
  /** všechny ulice dlaždice, když se staví po částech: podle nich se zavřou mezery a okraje zářezu; null = zavírá je jiná část */
  closing?: Pick<RoadTileInput, 'roads' | 'rails'> | null;
  /** sem se zapíšou opěrné zídky ulice jako překážky [ax, az, bx, bz, pata, koruna, koruna v konci] */
  banks?: number[];
  /** sem se zapíšou díly dlažby mezi ulicí a souběžnou pěšinou (generátor podle nich vyřízne terén) */
  aprons?: BankPiece[];
  /** terén pro conformToTerrain (pásy pak sledují jeho trojúhelníky) */
  /** ve workeru celá data terénu; syntetické mřížky v testech výšku hladiny nemají */
  grid?: TerrainGrid & { waterLevelAsl?: number };
  /** dlážděná plocha náměstí (OSM `square`/`plaza`): trať tudy vede v kostkách, ne na samostatném tělese */
  paved?: (x: number, z: number) => boolean;
  /** Skutečný obrys vegetačního krytu trati (bez přejezdů). */
  grassTrack?: (x: number, z: number) => boolean;
  /** trávník z OSM: mezi ulicí a pěšinou zůstane zelený */
  lawn?: (x: number, z: number) => boolean;
  /** zastávky tramvají v okolí: ostrůvek mezi vozovkou a kolejí s vodicím pásem */
  tramStops?: readonly { x: number; z: number }[];
  /** zastávky [x, z, směr]… na ose trasy (`parkingStops`), podle kterých se doplní chybějící nástupiště */
  platformStops?: readonly number[];
  /** Vlastní zdroj pro testy, ve hře lokální výřez OSM. */
  platforms?: readonly PlatformRec[];
}
export interface RoadGeo {
  /** odstup nakresleného povrchu pro nohy postav (footingMap.ts), jen v prvním kvadrantu s geometrií */
  footing?: Footing;
  /** nástupní ostrůvky dlaždice ve vozovce (transit/stopStand.ts), jen v prvním kvadrantu s geometrií */
  islands?: Float32Array;
  /** opěrné zídky ulic pod svahem jako překážky (po sedmi číslech), jen v prvním kvadrantu s geometrií */
  banks?: Float32Array;
  /** plochy výš než terén pro `Collision.groundAt` (raisedFaces.ts), jen v prvním kvadrantu s geometrií */
  raised?: { faces: Float32Array; crowns?: number; index: Int32Array };
  stefanik?: { vertices: number; indices: number; surface: SurfacePaint; cut: RoadGeo | null };
  position: Float32Array; color: Uint8Array; road: Float32Array; mask: Uint8Array; lane: Uint16Array; index: Uint32Array;
}

/**
 * Stopčára, která se v nákresu nekreslí: jiná ze stejné křižovatky ji kříží a je širší. Dvě rozbíhající se větve
 * (předmostí Čechova mostu) by jinak nakreslily bílý X. Jen kresba, auta zastavují dál na obou.
 */
export function crossedStopLine(st: StopLine, all: readonly StopLine[]): boolean {
  if (st.ctrl === undefined) return false;
  const ends = (q: StopLine) => { const rx = -Math.cos(q.h), rz = Math.sin(q.h); return [q.x + rx * q.u0, q.z + rz * q.u0, q.x + rx * q.u1, q.z + rz * q.u1]; };
  const [ax, az, bx, bz] = ends(st), width = st.u1 - st.u0;
  return all.some((o) => {
    if (o === st || o.ctrl !== st.ctrl) return false;
    const wider = o.u1 - o.u0;
    if (wider < width || (wider === width && (o.x - st.x || o.z - st.z) >= 0)) return false;
    const [cx, cz, dx, dz] = ends(o), d = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx);
    if (Math.abs(d) < 1e-6) return false;
    const t = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / d, u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / d;
    // 0,4 m od konce: dotyk konců dvou čar není kříž
    const mt = 0.4 / Math.hypot(bx - ax, bz - az), mu = 0.4 / Math.hypot(dx - cx, dz - cz);
    return t > mt && t < 1 - mt && u > mu && u < 1 - mu;
  });
}

/**
 * Vnější konec nakreslené stopčáry (u). Šířku dává cesta z OSM; na předmostí Palackého mostu je ale vozovka
 * šikmo k ulici a užší, čára proto končí před obrubníkem. Dopravní AI a hodnocení jízdy rozsah `u0`–`u1` nemění.
 */
export function stopLineEnd(st: StopLine): number {
  const f = PALACKEHO_FRAME, end = st.u1 - 0.3;
  if (!onPalackehoApron(f.station(st.x, st.z), f.offset(st.x, st.z))) return end;
  const fx = Math.sin(st.h), fz = Math.cos(st.h), rx = -fz, rz = fx;
  // oba rohy konce čáry (šířka 0,5 m) musí ležet ve vozovce
  const outside = (u: number) => [-0.25, 0.25].some((v) => {
    const x = st.x + rx * u + fx * v, z = st.z + rz * u + fz * v, s = f.station(x, z);
    return Math.abs(f.offset(x, z)) > palackehoApronRoadHalf(Math.max(s, -6.9));
  });
  let u = end;
  while (u > st.u0 && outside(u)) u -= 0.01;
  return u;
}

/** druhy pásů (bity 8–11 kódu) */
export const KIND = { carriage: 0, sidewalk: 1, curb: 2, footway: 3, zebra: 4, stopline: 5, tram: 6, pedestrian: 7, nonAsphalt: 8, arrow: 9, mosaic: 10, stairRail: 11 };
/** Zebra navazující na nátěr mostovky má pevný začátek pruhů i po ořezu pásu. */
export const FIXED_ZEBRA = 1;
/** Tramvajový pás s vlastní geometrií hlav. Pod ocelí zůstane jen povrch lože. */
export const RAIL_BED_ONLY = 2;
/** Pás trati v překryté rozvětvce ve svahu (napojení Štefánikova mostu). Shader počítá s okem nejméně 1,5 m nad ním:
 * posun podle skutečného sklonu pohledu se tam vrchol od vrcholu liší o metry a pásy téže roviny se v hloubce rozejdou
 * (schod v kolejích). Jinde zůstává plný posun, na Chotkově by jinak prorazila dlažba chodníku. */
export const RAIL_STEADY = 8;
/** nástupiště nádraží: chodník s tímto „počtem pruhů“ má v Ultra betonové dlaždice místo mozaiky */
export const PLATFORM_TILES = 1;
/** koruna opěrné zídky: obrubník s tímto „počtem pruhů“, podle něj ji `raisedFaces.ts` pozná */
export const BANK_CROWN = 1;
/** dlážděný okraj mezi ulicí a svahem, který ji sotva převyšuje: chodník s tímto „počtem pruhů“ */
export const BANK_EDGE = 2;
/** krycí deska opěrné zídky: výška na líci (m) a o kolik je světlejší než zdivo (barvy nábřežních zdí) */
export const COPING = 0.26, COPING_TONE = 1.44;
/** kód značení: pruhy (0–7) | jednosměrka 8 | střed (16 přerušovaná, 32 plná, 48 dvojitá) | krajnice 64 | dlažba 128 | druh << 8 */
export function roadCode(lanes: number, oneway: boolean, center: 0 | 1 | 2 | 3, edge: boolean, sett: boolean, kind: number): number {
  return Math.min(7, lanes) | (oneway ? 8 : 0) | (center << 4) | (edge ? 64 : 0) | (sett ? 128 : 0) | (kind << 8);
}

/** pěší pás v parku (bit jednosměrky, který pěší pásy jinak nemají): sníh se na něm udusá, neuklízí (ultra/snowShader.ts) */
export const GREEN_PATH = 8;
/** pěší pás po náměstí (bit přerušované čáry): sníh má u kraje stejný jas jako dlažba kolem */
export const SQUARE_PATH = 16;

export const coordKey = (x: number, z: number): number => (Math.round(x * 10) + 200000) * 400000 + (Math.round(z * 10) + 200000);

export const CARRIAGE = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'unclassified', 'residential', 'living_street', 'service', 'service_minor', 'busway']);
/** výška vozovky nad terénem podle třídy (vyšší třída navrchu v křižovatkách) */
const rankOf = roadRank;
/** dlažba v křižovatce s asfaltem téže třídy leží o půl stupně výš, ve stejné výšce by se obě plochy prolínaly (m) */
const SETT_ABOVE = 0.002;
/** desetinná část kódu vozovky je její pořadí v křižovatce (půlstupně třídy / LAYER_STEPS, pod 0,5), shader podle něj z dálky zvětší odstup */
export const LAYER_STEPS = 40;
/** výška pásu tramvajové trati: nad vozovkou každé třídy */
export const TRAM_LIFT = 0.07;
/** odstup pásů kolejí, které leží přes sebe ve výhybkách nádraží */
const YARD_STEP = 0.004;

type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
export const C = {
  asphaltMajor: hex('#46484c'), asphalt: hex('#515256'), asphaltMinor: hex('#5c5c5d'), sett: hex('#6c665f'), concrete: hex('#86847f'), unpaved: hex('#8a7a62'),
  sidewalk: hex('#a29c93'), curb: hex('#8c8882'), paving: hex('#b2a999'), path: hex('#9a8a70'), cycleway: hex('#7a5a50'), steps: hex('#9c9284'),
  pedestrian: hex('#b7ae9f'), settWalk: hex('#9a958d'), tram: hex('#4d4e51'), white: hex('#e8e6df'), ballast: hex('#635e57'), grassTrack: hex('#758655'), wall: hex('#918675'),
};

export type TerrainGrid = Pick<TerrainData, 'x0' | 'z0' | 'cell' | 'nx' | 'nz' | 'heights' | 'cut'>;

/** výška povrchu terénu tak, jak ho kreslí GPU */
export const terrainSurface: (d: TerrainGrid, x: number, z: number) => number = surfaceHeight;

export class Buf {
  pos: number[] = []; col: number[] = []; road: number[] = []; mask: number[] = []; lane: number[] = []; idx: number[] = [];
  /** kolik prvních indexů patří hotové vozovce (pásy trati a značení leží až na ní) a zda do ní zasáhl ořez */
  base = 0; clipped = false;
  v(x: number, y: number, z: number, c: RGB, u: number, s: number, hw: number, code: number, m: number, lane = 0): number {
    const i = this.pos.length / 3;
    this.pos.push(x, y, z); this.col.push(c[0], c[1], c[2]); this.road.push(u, s, hw, code); this.mask.push(Math.round(m * 255));
    this.lane.push(lane);
    return i;
  }
  append(o: Buf): void {
    const n = this.pos.length / 3;
    for (const k of ['pos', 'col', 'road', 'mask', 'lane'] as const) for (const v of o[k]) this[k].push(v);
    for (const i of o.idx) this.idx.push(i + n);
  }
}

interface Sample { s: number; x: number; z: number; rx: number; rz: number; m: number; portalY?: number }

/** vzorky polyline: vrcholy + zlomy + zhuštění tam, kde se terén pod úsečkou ohýbá (maxSeg, odchylka dev) */
function samplePolyline(p: ArrayLike<number>, breaks: number[], height: (x: number, z: number) => number, maxSeg = 12, devMax = 0.025, ends: (WayJoin | undefined)[] = [], minSeg = 2.5): Sample[] {
  const n = p.length >> 1;
  const cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]));
  const L = cum[n - 1];
  const ss = new Set<number>(cum.map((v) => Math.round(v * 100) / 100));
  for (const b of breaks) if (b > 0 && b < L) ss.add(Math.round(b * 100) / 100);
  const sorted = [...ss].sort((a, b) => a - b);
  const at = (s: number): [number, number, number] => {
    let i = 1;
    while (i < n - 1 && cum[i] < s) i++;
    const l = cum[i] - cum[i - 1] || 1;
    const t = Math.max(0, Math.min(1, (s - cum[i - 1]) / l));
    return [p[(i - 1) * 2] + (p[i * 2] - p[(i - 1) * 2]) * t, p[(i - 1) * 2 + 1] + (p[i * 2 + 1] - p[(i - 1) * 2 + 1]) * t, i];
  };
  // adaptivní zhuštění podle zakřivení terénu (max. 12 m, min. 2,5 m)
  const out: number[] = [];
  const refine = (s0: number, s1: number, depth: number) => {
    const len = s1 - s0;
    if (len > maxSeg || (len > minSeg && depth < 4)) {
      const sm = (s0 + s1) / 2;
      const [x0, z0] = at(s0), [x1, z1] = at(s1), [xm, zm] = at(sm);
      const dev = Math.abs(height(xm, zm) - (height(x0, z0) + height(x1, z1)) / 2);
      if (len > maxSeg || dev > devMax) { refine(s0, sm, depth + 1); out.push(sm); refine(sm, s1, depth + 1); return; }
    }
  };
  for (let k = 0; k < sorted.length; k++) {
    out.push(sorted[k]);
    if (k + 1 < sorted.length) refine(sorted[k], sorted[k + 1], 0);
  }
  out.sort((a, b) => a - b);
  // normály s ohybem (miter) v původních vrcholech
  const samples: Sample[] = [];
  for (const s of out) {
    const [x, z, i] = at(s);
    let dx = p[i * 2] - p[(i - 1) * 2], dz = p[i * 2 + 1] - p[(i - 1) * 2 + 1];
    let m = 1;
    const vi = cum.findIndex((c) => Math.abs(c - s) < 0.006);
    const from = vi === 0 ? ends[0] : undefined, to = vi === n - 1 ? ends[1] : undefined;
    if ((vi > 0 && vi < n - 1) || from || to) {
      const ax = from ? -from.dx : p[vi * 2] - p[(vi - 1) * 2], az = from ? -from.dz : p[vi * 2 + 1] - p[(vi - 1) * 2 + 1];
      const bx = to ? to.dx : p[(vi + 1) * 2] - p[vi * 2], bz = to ? to.dz : p[(vi + 1) * 2 + 1] - p[vi * 2 + 1];
      const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1;
      dx = ax / la + bx / lb; dz = az / la + bz / lb;
      const cosHalf = Math.hypot(dx, dz) / 2;
      m = 1 / Math.max(0.5, cosHalf);
    } else if (vi === 0) { dx = p[2] - p[0]; dz = p[3] - p[1]; }
    const l = Math.hypot(dx, dz) || 1;
    // vpravo od směru (x = východ, z = jih): (-dz, dx)
    samples.push({ s, x, z, rx: -dz / l, rz: dx / l, m });
  }
  return samples;
}

/** navazující cesty na začátku a na konci `p`: společná kolmice obou pásů, aby na styku nevznikl zub ani mezera */
function endJoins(p: ArrayLike<number>, id: number, joins: RoadTileInput['joins']): (WayJoin | undefined)[] {
  const n = p.length;
  const side = (i: number, j: number) => {
    const next = joins?.get(coordKey(p[i], p[i + 1]));
    if (!next?.some((w) => w.id === id)) return undefined;
    const other = next.find((w) => w.id !== id && (w.to === undefined || w.to === id));
    // ostrý zpětný zlom: ohnutá kolmice by pás překřížila
    return other && other.dx * (p[j] - p[i]) + other.dz * (p[j + 1] - p[i + 1]) < 0 ? other : undefined;
  };
  return [side(0, 2), side(n - 2, n - 4)];
}

/** intervaly [s0, s1], kde cestu `id` kříží jiné silnice (poloměr = polovina nejširší z ostatních) */
function junctionIntervals(p: ArrayLike<number>, id: number, junctions: Map<number, { id: number; w: number }[]>, pad: number): [number, number][] {
  const out: [number, number][] = [];
  let s = 0;
  const n = p.length >> 1;
  for (let i = 0; i < n; i++) {
    if (i) s += Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
    const list = junctions.get(coordKey(p[i * 2], p[i * 2 + 1]));
    if (!list) continue;
    let r = 0;
    for (const j of list) if (j.id !== id) r = Math.max(r, j.w / 2);
    if (r > 0) out.push([s - r - pad, s + r + pad]);
  }
  return out;
}

const inIntervals = (s: number, iv: [number, number][]) => iv.some(([a, b]) => s > a && s < b);

/**
 * Pás podél vzorků: sloupce (příčná poloha u, zvednutí nad terénem). Dva sloupce se stejným u tvoří svislou
 * stěnu (obrubník). skip(s0, s1) vynechá úsek (chodník v křižovatce).
 */
function strip(bufs: Buf[], quad: (x: number, z: number) => number, smp: Sample[], cols: { u: number; lift: number }[], color: RGB, hw: number, code: number,
  height: (x: number, z: number) => number, mask: (s: number) => number = () => 1, skip?: (s0: number, s1: number) => boolean, phase = 0, lane = 0, straighten = false): void {
  let prev: number[] | null = null;
  let prevQ = -1;
  for (let k = 0; k < smp.length; k++) {
    const a = smp[k];
    const q = k + 1 < smp.length ? quad((a.x + smp[k + 1].x) / 2, (a.z + smp[k + 1].z) / 2) : prevQ;
    const segSkip = k + 1 < smp.length && skip ? skip(a.s, smp[k + 1].s) : false;
    // vrcholy v bufferu kvadrantu úseku, který začíná v tomto vzorku (a pro uzavření předchozího)
    const make = (qq: number) => {
      const b = bufs[qq];
      // výška: nejvyšší terén ze všech sloupců stejného u (aby pás nikde nebyl pod terénem)
      const ys = cols.map((c) => a.portalY ?? height(a.x + a.rx * c.u * a.m, a.z + a.rz * c.u * a.m));
      // Za výhybkou se příčný profil vrací ke dvěma rovným polovinám vozovky.
      // Pětimetrový přechod zachová společné vrcholy i sklon u obou krajů.
      if (straighten && a.x > 510) {
        const mid = (ys.length - 1) / 2, t = Math.min(1, (a.x - 510) / 5);
        for (let j = 1; j < ys.length - 1; j++) {
          const edge = j < mid ? 0 : ys.length - 1;
          const y = ys[mid] + (ys[edge] - ys[mid]) * Math.abs(cols[j].u / hw);
          ys[j] += (y - ys[j]) * t;
        }
      }
      return cols.map((c, ci) => b.v(a.x + a.rx * c.u * a.m, ys[ci] + c.lift, a.z + a.rz * c.u * a.m, color, c.u, a.s + phase, hw, code, mask(a.s), lane));
    };
    let cur: number[] | null = null;
    if (prev && prevQ >= 0) {
      cur = make(prevQ);
      const b = bufs[prevQ];
      for (let c = 0; c + 1 < cols.length; c++) {
        const p0 = prev[c], p1 = prev[c + 1], c0 = cur[c], c1 = cur[c + 1];
        // CCW při pohledu shora (osa z na jih): p0, p1, c0 / p1, c1, c0 — sloupce rostou doprava
        b.idx.push(p0, p1, c0, p1, c1, c0);
      }
    }
    if (k + 1 < smp.length && !segSkip) { prev = cur && q === prevQ ? cur : make(q); prevQ = q; } else { prev = null; prevQ = -1; }
  }
}

/**
 * Kamenná zeď je obrubník s bitem 8 (jednosměrka u vozovky): v = metry podél zdi, u = vzdálenost od líce na koruně, na líci
 * −1 − hloubka pod korunou; líc bez krycí desky má stálé u hluboko pod ní.
 */
const STONE_WALL = roadCode(0, true, 0, false, false, KIND.curb), FACE = 1, PLAIN_FACE = -9;
const CONCRETE_WALL = STONE_WALL | 16, CONCRETE_WALL_COLOR = hex('#858789');
export const SMOOTH_WALL = `(kind == ${KIND.curb} && (code & 24) == 24)`;
/** GLSL: svislý líc kamenné zdi. Déšť ani sníh na něm nedrží; potřebuje `kind`, `code` a znaménko `vRoad.x`, ne jeho velikost. */
export const WALL_FACE = `(kind == ${KIND.curb} && (code & 8) != 0 && vRoad.x < -0.5)`;
/** nejmenší výška ulice nad zemí, od které se její bok zavře zídkou (m), a hloubka zídky pod zemí */
const DROP = 0.15, WALL_FOOT = 0.4, FILL_LIFT = 0.03, DECK_FILL_LIFT = 0.02;
const STEFANIK_WEST_ROAD = 1186241448;
/** Bok vozovky počítá s chodníkem v její výšce a trčel by uprostřed chodníku 856871032: tam končí pod dlažbou. */
const underStefanikWalk = (x: number, z: number, y: number) => z > -860 && z < -856.6 && stefanikWalkRamp(x) > -Infinity
  ? Math.min(y, stefanikWalkRamp(x) + FOOTWAY_LIFT - 0.03) : y;

/** Bok ulice, která stojí nad zemí (nábřeží): svislá zídka od okraje pásu do země. */
function sideWalls(bufs: Buf[], quad: (x: number, z: number) => number, smp: Sample[], hw: number, lift: number, top: (x: number, z: number) => number, ground: (x: number, z: number) => number, dug = false, road?: RoadRec, concrete = false, banks?: number[]): void {
  // cesta zářezem stojí nad ulicí, od které stoupá, ne nad zemí těsně pod sebou
  const low = dug ? smp.reduce((y, q) => Math.min(y, top(q.x, q.z)), Infinity) : Infinity;
  for (const sg of [-1, 1]) for (let k = 0; k + 1 < smp.length; k++) {
    const [a, b] = sg < 0 ? [smp[k], smp[k + 1]] : [smp[k + 1], smp[k]];
    // První levý díl sjezdu na náplavku leží uvnitř asfaltu spodní ulice.
    if (road?.id === 141493865 && sg < 0 && k === 0) continue;
    const width = sg > 0 && road?.id === 904256663 ? road.w / 2 : hw;
    const ends = [a, b].map((q) => { const x = q.x + q.rx * width * sg * q.m, z = q.z + q.rz * width * sg * q.m; return { x, z, s: q.s, y: underStefanikWalk(x, z, top(x, z) + lift), g: Math.min(low, ground(x, z)) }; });
    if (ends.every((e) => e.y - lift - e.g < DROP)) continue;

    const buf = bufs[quad((a.x + b.x) / 2, (a.z + b.z) / 2)];
    const color = concrete ? CONCRETE_WALL_COLOR : C.wall, code = concrete ? CONCRETE_WALL : STONE_WALL;
    const [p, q] = ends.map((e) => [buf.v(e.x, e.y, e.z, color, PLAIN_FACE, e.s, width, code, 1), buf.v(e.x, Math.min(e.g, e.y) - WALL_FOOT, e.z, color, PLAIN_FACE, e.s, width, code, 1)]);
    const [u, v] = ends;
    banks?.push(u.x, u.z, v.x, v.z, Math.min(u.g, v.g) - WALL_FOOT, u.y, v.y);
    // přední stranou ven od ulice
    buf.idx.push(p[0], q[0], p[1], p[1], q[0], q[1]);
  }
}

/** severně od této souřadnice z leží jen severní předmostí Čechova mostu */
const CECH_NORTH_Z = -600;
/** spodní vozovky pod severním předmostím (historicBridgeLayout.ts) */
const CECH_UNDER = new Set([28159126, 52953337, 1215035747]);

/** Mezery mezi pásy ulice nad zemí zakryje asfalt o kousek níž než vozovka, volný okraj zavře zídka. */
function fillStreet(bufs: Buf[], quad: (x: number, z: number) => number, inp: RoadTileInput, aprons: readonly BankPiece[] = []): void {
  // buňka výplně (1 m), která zasahuje do plochy k pěšině: asfalt by přes ni vyčníval
  const rings = aprons.flatMap(({ ax, az, bx, bz, walk }) => walk ? [[ax, az, bx, bz, walk.bx, walk.bz, walk.ax, walk.az]] : []);
  const paved = rings.length ? (x: number, z: number) => rings.some((r) => [[0, 0], [-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]].some(([a, b]) => pointInRing(x + a, z + b, r))) : undefined;
  const walk = (id: number, t: string) => (inp.way(id)?.flags ?? 0) & 6 ? SIDEWALK_W[(inp.way(id)?.cls ?? t).replace('_link', '')] ?? SIDEWALK_MIN_W : 0;
  // Severní předmostí Čechova mostu: cesty (`cechApproaches`) i koleje leží na profilu mostu, ne na úrovni ulice,
  // a výplň ve výšce ulice by jimi prorážela až o 2 dm (zubatá dlažba, klíny, vlnité koleje). Jižní konec je pravý břeh.
  // Severní cesty a koleje leží na profilu mostu: výplň je bere jako jednu skupinu (`streetFill` porovnává funkce
  // podle identity), jinak mezi pásy různých profilů ulic zůstávaly díry se stěnou k zemi.
  const { cech } = inp, onDeck = cech && ((x: number, z: number) => cech(x, z) ?? inp.height(x, z));
  const level = (r: { id: number; p: ArrayLike<number> }, onCech: boolean) => {
    const flat = inp.street!(r.id);
    return flat && onDeck && onCech && Array.from(r.p).every((v, i) => !(i % 2) || v < CECH_NORTH_Z) ? onDeck : flat;
  };
  const { rects, edges } = streetFill([
    ...inp.roads.filter((r) => !r.bridge && !r.tunnel && r.p.length >= 4).map((r) => ({ p: r.p, hw: r.w / 2 + walk(r.id, r.t), h: ownHeight(r.id) ? undefined : level(r, cechApproaches.has(r.id)), below: !!cech && CECH_UNDER.has(r.id) })),
    ...inp.rails.filter((r) => r.t === 'tram' && !r.bridge && !r.tunnel).map((r) => ({ p: r.p, hw: BED, h: level(r, true) })),
  ], inp.rect, inp.height, paved);
  // Od konce kolejí na mostě dál kreslí vozovku předmostí sám most: výplň nad ní by byla vidět jako metrové schody.
  const code = roadCode(0, false, 0, false, false, KIND.carriage);
  // Na mostovce leží cesty jen FOOTWAY_LIFT nad profilem: výplň o 3 mm níž by jimi probleskovala (čárkovaná linka).
  const liftOf = (h: (x: number, z: number) => number) => h === onDeck ? DECK_FILL_LIFT : FILL_LIFT;
  for (const rect of rects) {
    const { x0, z0, x1, z1, h } = rect, lift = liftOf(h), q = quad((x0 + x1) / 2, (z0 + z1) / 2);
    const pieces = cech ? outsideCechMouth([[x0, z0], [x0, z1], [x1, z1], [x1, z0]], (x, z) => h(x, z) + lift, cech) : null;
    if (pieces && !pieces.length) continue;
    const house = HOUSE_PAVING.find(([ax, az, bx, bz]) => (x0 + x1) / 2 > ax && (x0 + x1) / 2 < bx && (z0 + z1) / 2 > az && (z0 + z1) / 2 < bz);
    const color = !house ? C.asphalt : house[4] ? C.settWalk : C.paving, surface = !house ? code : roadCode(0, false, 0, false, house[4], KIND.footway);
    const buf = inp.deckFill?.(rect, q) ?? bufs[q], vertex = ([x, z]: readonly [number, number]) => buf.v(x, h(x, z) + lift, z, color, x - x0, z, 50, surface, 0);
    if (pieces) for (const piece of pieces) {
      const v = piece.map(vertex);
      for (let k = 1; k + 1 < v.length; k++) buf.idx.push(v[0], v[k], v[k + 1]);
    } else {
      const v = ([[x0, z0], [x0, z1], [x1, z0], [x1, z1]] as const).map(vertex);
      buf.idx.push(v[0], v[1], v[2], v[2], v[1], v[3]);
    }
  }
  const street = rects.find((r) => HOUSE_PAVING.some(([ax, az, bx, bz]) => r.x0 > ax - 1 && r.x0 < bx && r.z0 > az - 1 && r.z0 < bz))?.h;
  if (street) houseApron(bufs, quad, inp.rect, street);
  const parts = edges.flatMap((e) => (cech && edgeOutsideCechMouth([e.ax, e.az], [e.bx, e.bz], (x, z) => e.h(x, z) + liftOf(e.h), cech)?.map(([[ax, az], [bx, bz]]) => ({ ...e, ax, az, bx, bz }))) || [e]);
  for (const { ax, az, bx, bz, h } of parts) {
    const ends = [[ax, az], [bx, bz]].map(([x, z]) => ({ x, z, y: h(x, z) + liftOf(h), g: inp.height(x, z) }));
    if (ends.every((e) => e.y - e.g < DROP)) continue;
    const buf = bufs[quad((ax + bx) / 2, (az + bz) / 2)], [p, q] = ends.map((e) => [buf.v(e.x, e.y, e.z, C.wall, PLAIN_FACE, e.x + e.z, 1, STONE_WALL, 1), buf.v(e.x, Math.min(e.g, e.y) - WALL_FOOT, e.z, C.wall, PLAIN_FACE, e.x + e.z, 1, STONE_WALL, 1)]);
    buf.idx.push(p[0], q[0], p[1], p[1], q[0], q[1], p[0], p[1], q[0], q[0], p[1], q[1]);
  }
}

/** Nárožní dům u Rašínova nábřeží (142323344): mezi chodníkem a zdí zbyde pruh, který zakrývá jen výplň ulice.
 * U domu je proto v dlažbě chodníku, ne v asfaltu (tmavé klíny u paty). [x0, z0, x1, z1, dlažba z kostek] */
const HOUSE_PAVING: readonly (readonly [number, number, number, number, boolean])[] = [[-496.5, 1773.5, -492.8, 1795.5, true], [-495.5, 1770.5, -476, 1775, false]];

/** Líce téhož domu do nábřeží a do boční ulice [x0, z0, x1, z1, normála ven, dlažba z kostek]: dlažba od zdi přes
 * okraj chodníku, jinak mezi nimi zůstane škvíra, v noci ostrá tmavá linka pod výklady. */
const HOUSE_FRONTS = [[-495.2, 1774.7, -492.5, 1795.4, -0.99, 0.13, true], [-495.2, 1774.7, -476.2, 1772.3, -0.13, -0.99, false]] as const;
// pata domu (footDatum v world/terminalFacade.ts); jižním koncem chodník klesá až 0,1 m pod ni
const APRON = 0.75, APRON_FOOT = 7.655;

function houseApron(bufs: Buf[], quad: (x: number, z: number) => number, { minX, minZ, maxX, maxZ }: RoadTileInput['rect'], h: (x: number, z: number) => number): void {
  for (const [ax, az, bx, bz, nx, nz, sett] of HOUSE_FRONTS) {
    if (ax < minX || ax >= maxX || az < minZ || az >= maxZ) continue;
    const length = Math.hypot(bx - ax, bz - az), n = Math.ceil(length + APRON), color = sett ? C.settWalk : C.paving, surface = roadCode(0, false, 0, false, sett, KIND.footway);
    for (let i = 0; i < n; i++) {
      // o šířku pruhu za roh, ať se obě strany na nároží potkají
      const [s, t] = [i, i + 1].map((k) => -APRON + (length + APRON) * k / n), buf = bufs[quad(ax + (bx - ax) * s / length, az + (bz - az) * s / length)];
      const v = ([[s, 0], [s, APRON], [t, 0], [t, APRON]] as const).map(([u, w]) => {
        const x = ax + (bx - ax) * u / length + nx * w, z = az + (bz - az) * u / length + nz * w;
        // u zdi nejníž na patě: pod ní by byla vidět tmavá stěna základu
        return buf.v(x, w ? h(x, z) + FILL_LIFT : Math.max(h(x, z) + FILL_LIFT, APRON_FOOT), z, color, u, w, 50, surface, 0);
      });
      // líc vzhůru u obou stran (pořadí podle toho, na které straně od líce je normála)
      if ((bx - ax) * nz - (bz - az) * nx > 0) buf.idx.push(v[0], v[1], v[2], v[2], v[1], v[3]);
      else buf.idx.push(v[0], v[2], v[1], v[2], v[3], v[1]);
    }
  }
}

// Slepý vjezd na Klárově lemuje souvislá plocha kostek bez obrubníku.
const KLAROV_DRIVE = 61972845;

/** Opěrné zídky pod svahem: líc u chodníku a koruna, která zakryje okraj terénu. */
/** vrací díly zídek a ploch k pěšině, aby je výplň mezer nepřekryla */
function bankWalls(bufs: Buf[], quad: (x: number, z: number) => number, inp: RoadTileInput): BankPiece[] {
  const strips = streetStrips({ roads: inp.roads, rails: inp.rails, way: inp.way, street: inp.street! }, ownHeight, digPath), ids = new Set(strips.map((s) => s.id)), code = STONE_WALL | BANK_CROWN, edging = roadCode(BANK_EDGE, false, 0, false, false, KIND.sidewalk);
  const raw = inp.grid && { ...inp.grid, cut: undefined }, land = raw ? (x: number, z: number) => surfaceHeight(raw, x, z) : inp.height;
  // cesta na zemi vede po svahu; země pod ulicí by ji v zářezu srazila k chodníku a zídka by se před ní přerušila
  const paths = inp.roads.filter((r) => !r.bridge && !r.tunnel && r.p.length >= 4 && !ids.has(r.id)).map((r) => ({ p: r.p, w: r.w, h: inp.street!(r.id) ?? land, walk: r.t === 'footway' ? inp.street!(r.id) ?? inp.height : undefined }));
  const pieces = bankPieces(strips, paths, inp.rect, land, inp.edgeRails, inp.grid?.cut)
    .filter(({ax,az,bx,bz})=>{
      // Na říční straně přechází stezka do tunelu bez opěrné zdi uprostřed chodníku.
      const x=(ax+bx)/2, z=(az+bz)/2;
      return !(x> -390 && x< -373 && z>2640 && z<2656);
    }).map((q) => {
      // Čechův most: první díl zídky by začínal uvnitř přístřešku zastávky (OSM way 1392539734), zůstane tam jen dlážděný okraj.
      if (q.low || !(q.ax > -329 && q.ax < -325.5 && q.az > -733 && q.az < -728)) return q;
      const top = q.foot + BANK_FOOT + BANK_RISE, topB = q.footB + BANK_FOOT + BANK_RISE, drop = BANK_RISE - 0.06;
      const back = q.back - drop, backB = q.backB - drop;
      return { ...q, low: true, cut: true, top, topB, back, backB, mid: (top + back) / 2, midB: (topB + backB) / 2 };
    });
  const spot = (x: number, z: number) => `${x.toFixed(2)},${z.toFixed(2)}`, tally = (list: typeof pieces) => {
    const n = new Map<string, number>();
    for (const q of list) for (const k of [spot(q.ax, q.az), spot(q.bx, q.bz)]) n.set(k, (n.get(k) ?? 0) + 1);
    return n;
  };
  // Díl vynechaný u přístřešku se sousedům za souseda nepočítá (zídka dostane čelo), sám ale svůj volný konec uzavře.
  const all = tally(pieces), solid = tally(pieces.filter((q) => !('cut' in q)));
  for (const piece of pieces) {
    const { way, ax, az, bx, bz, nx, nz, foot, footB, top, topB, mid, midB, back, backB, low, from, s: sa, sB: sb } = piece, ends = 'cut' in piece ? all : solid;
    const buf = bufs[quad((ax + bx) / 2, (az + bz) / 2)], turn = (bx - ax) * nz - (bz - az) * nx > 0;
    if (piece.walk) {
      // dlažba od kraje vozovky po souběžnou pěšinu, oba okraje pod ně kousek zajedou
      const w = piece.walk, green = !!inp.lawn?.((ax + bx + w.ax + w.bx) / 4, (az + bz + w.az + w.bz) / 4), q = walkQuad(piece, w)
        .map(([x, z], i) => buf.v(x, (i % 2 ? w.yB : w.y) + FOOTWAY_LIFT - 0.004, z, green ? C.grassTrack : C.sidewalk, x, z, 50, green ? roadCode(0, false, 0, false, false, KIND.nonAsphalt) : edging, 0));
      for (const [i, j, k] of [[0, 2, 1], [1, 2, 3]]) buf.idx.push(q[i], turn ? q[j] : q[k], turn ? q[k] : q[j]);
      continue;
    }
    const sett = way === KLAROV_DRIVE;
    const v = (x: number, y: number, z: number, u: number, s: number) => low
      ? buf.v(x, y, z, sett ? C.settWalk : C.sidewalk, x, z, 50, sett ? edging | 128 : edging, 0)
      : buf.v(x, y, z, C.wall, u, s, 1, code, 1);
    const [cx, cz, dx, dz] = [ax + nx * BANK_CAP, az + nz * BANK_CAP, bx + nx * BANK_CAP, bz + nz * BANK_CAP], [ex, ez, fx, fz] = [(ax + cx) / 2, (az + cz) / 2, (bx + dx) / 2, (bz + dz) / 2];
    // líc má v u hloubku pod korunou, koruna vzdálenost od líce
    const p = [v(ax, foot, az, foot - top - FACE, sa), v(bx, footB, bz, footB - topB - FACE, sb), v(ax, top, az, -FACE, sa), v(bx, topB, bz, -FACE, sb), v(ax, top, az, 0, sa), v(bx, topB, bz, 0, sb), v(cx, back, cz, BANK_CAP, sa), v(dx, backB, dz, BANK_CAP, sb), v(cx, back - 0.6, cz, PLAIN_FACE, sa), v(dx, backB - 0.6, dz, PLAIN_FACE, sb), v(cx, back, cz, PLAIN_FACE, sa), v(dx, backB, dz, PLAIN_FACE, sb), v(ex, mid, ez, BANK_CAP / 2, sa), v(fx, midB, fz, BANK_CAP / 2, sb)];
    // líc k ulici, koruna nahoru, rub ke svahu
    for (const [i, j, k] of [[0, 2, 1], [1, 2, 3], [4, 12, 5], [5, 12, 13], [12, 6, 13], [13, 6, 7], [10, 8, 11], [11, 8, 9]]) buf.idx.push(p[i], turn ? p[j] : p[k], turn ? p[k] : p[j]);
    // volný konec zídky (u schodů) uzavře čelo
    for (const [x, z, X, Z, y0, y1, far, y2, ym] of [[ax, az, cx, cz, foot, top, 0, back, mid], [bx, bz, dx, dz, footB, topB, 1, backB, midB]]) if (ends.get(spot(x, z)) === 1) {
      const q = [v(x, y0, z, y0 - y1 - FACE, 0), v(x, y1, z, -FACE, 0), v(X, y0, Z, y0 - y2 - FACE, BANK_CAP), v(X, y2, Z, -FACE, BANK_CAP), v((x + X) / 2, ym, (z + Z) / 2, -FACE, BANK_CAP / 2)];
      for (const [i, j, k] of [[0, 1, 2], [2, 1, 3], [1, 4, 3]]) buf.idx.push(q[i], turn === !!far ? q[j] : q[k], turn === !!far ? q[k] : q[j]);
    }
    if (from) { // volný pás pro průjezd tramvaje mezi tělesem koleje a zídkou
      const [i, j, k, m] = [[from.ax, foot, from.az], [from.bx, footB, from.bz], [ax, foot, az], [bx, footB, bz]].map(([x, y, z]) => buf.v(x, y + BANK_FOOT + FILL_LIFT, z, C.asphalt, x, z, 50, roadCode(0, false, 0, false, false, KIND.carriage), 0));
      for (const [a, b, c] of [[i, k, j], [j, k, m]]) buf.idx.push(a, turn ? b : c, turn ? c : b);
    }
    if (low || !inp.banks) continue;
    // Na rohu nábřeží s výjezdem z Letenského tunelu klesá koruna až na obrubník.
    // Collision.resolve bere vyšší konec celého dílu. Kolize proto začne až tam,
    // kde líc nad ulicí opravdu dosáhne neprůchozích 20 cm. Kresba zůstává celá.
    const riseA = top - foot - BANK_FOOT, riseB = topB - footB - BANK_FOOT;
    if (way === 4086162 && riseA < 0.2 && riseB >= 0.2 && strips.some(s => s.id === 905438641 && inStrip(s, ax, az))) {
      const t = (0.2 - riseA) / (riseB - riseA);
      inp.banks.push(ax + (bx - ax) * t, az + (bz - az) * t, bx, bz, Math.min(foot, footB), top + (topB - top) * t, topB);
    } else inp.banks.push(ax, az, bx, bz, Math.min(foot, footB), top, topB);
  }
  return pieces;
}

/** Okraj vynechaného terénu: jinak by z ulice bylo vidět pod zem. */
function skirtWalls(bufs: Buf[], quad: (x: number, z: number) => number, inp: RoadTileInput): void {
  if (!inp.grid?.cut) return;
  for (const { ax, az, bx, bz, top, topB, foot, footB } of cutSkirt(inp.grid, inp.rect)) {
    const buf = bufs[quad((ax + bx) / 2, (az + bz) / 2)], across = Math.abs(bx - ax) > Math.abs(bz - az), v = (x: number, y: number, z: number) => buf.v(x, y, z, C.wall, PLAIN_FACE, across ? x : z, 1, STONE_WALL, 1), p = [v(ax, top, az), v(ax, foot, az), v(bx, topB, bz), v(bx, footB, bz)];
    buf.idx.push(p[0], p[1], p[2], p[2], p[1], p[3]);
  }
}
/** Mezery mezi ulicí, schody a zídkou, které v zářezu žádný pás nezakryje: dlažba nebo asfalt ve výšce plochy vedle. */
function patchGaps(bufs: Buf[], quad: (x: number, z: number) => number, { rect, grid }: RoadTileInput): void {
  const list = grid?.cut ? STREET_LEVELS.patches ?? [] : [], drive = roadCode(0, false, 0, false, false, KIND.carriage);
  for (let i = 0; i + 3 < list.length; i += 4) {
    const x = list[i] / 2, z = list[i + 1] / 2, y = list[i + 2] / 100, kind = list[i + 3];
    if (x < rect.minX || z < rect.minZ || x >= rect.maxX || z >= rect.maxZ) continue;
    const buf = bufs[quad(x, z)], v = [[0, 0], [0, 0.5], [0.5, 0], [0.5, 0.5]].map(([a, b]) => kind === 1 ? buf.v(x + a, y, z + b, C.wall, 0.3, x + a, 1, STONE_WALL | BANK_CROWN, 1) : kind === 2 ? buf.v(x + a, y, z + b, C.sidewalk, x + a, z + b, 50, roadCode(BANK_EDGE, false, 0, false, false, KIND.sidewalk), 0) : buf.v(x + a, y, z + b, C.asphalt, a, z + b, 50, drive, 0));
    buf.idx.push(v[0], v[1], v[2], v[2], v[1], v[3]);
  }
}
// Mezi samostatně zaměřenou stezkou a vozovkou je u portálů klín.
// Společný profil má po celé délce tentýž okraj dlažby a čela obruby.
function portalPaving(bufs:Buf[],quad:(x:number,z:number)=>number,inp:RoadTileInput) {
  const height=inp.street?.(4890563);
  if (!height) return;
  const walk=roadCode(0,false,0,false,false,KIND.sidewalk);
  for (const rows of portalWalks) for (let i=1;i<rows.length;i++) {
    const a=rows[i-1], b=rows[i], buf=bufs[quad(a[2],a[0])];
    const section=([z,west,x,east]:number[])=>{
      const y=height(east,z), top=y+0.15;
      const v=(u:number,h:number,c:RGB,code:number)=>buf.v(u,h,z,c,u,z,50,code,0);
      return [v(west,y-1.6,C.curb,curbCode),v(west,top,C.curb,curbCode),
        v(west,top,C.sidewalk,walk),v(x-0.16,top,C.sidewalk,walk),
        v(x-0.16,top,C.curb,curbCode),v(x,top,C.curb,curbCode),
        v(x,top,C.curb,curbCode),v(x,y-0.1,C.curb,curbCode),
        v(x,y+0.042,C.asphalt,0),v(east,y+0.042,C.asphalt,0)];
    };
    const p=section(a),q=section(b);
    for(let k=0;k<p.length;k+=2) buf.idx.push(p[k],q[k],q[k+1],p[k],q[k+1],p[k+1]);
  }
}

/** Dlažba je ve výšce chodníku, rozdíl proti vozovce drží její svislá opěra. */
function stefanikVerge(bufs: Buf[], quad: (x: number, z: number) => number, inp: RoadTileInput) {
  const walk = inp.roads.find((r) => r.id === STEFANIK_WALK.id);
  const walkHeight = walk && inp.street?.(walk.id);
  if (!walk || !walkHeight) return;
  const west = inp.roads.find(r => r.id === STEFANIK_WEST_ROAD), westFrom = 246.3;
  const top = new PavingTop(bufs, [[west ? westFrom : 262, -861, 300, -860]]);
  const code = roadCode(0, false, 0, false, false, KIND.footway), half = walk.w / 2;
  const { from, to } = STEFANIK_WALK;
  const axis = (p: ArrayLike<number>, x: number) => {
    for (let i = 2; i < p.length; i += 2) {
      const t = (x - p[i - 2]) / (p[i] - p[i - 2]);
      if (t >= 0 && t <= 1) return p[i - 1] + t * (p[i + 1] - p[i - 1]);
    }
    return undefined;
  };
  // Dlažba přesahuje pod líc zdi a 0,1 m pod chodník. Osa vozovky je z OSM 1186241448, 998180851 a 904197386.
  const section = (x: number) => {
    const z = axis(walk.p, x), isWest = x < from;
    const road = isWest && west ? axis(west.p, Math.max(west.p[0], x))
      : axis([263.3, -862.2, 292.2, -861, 307, -861.4], Math.max(263.3, x));
    if (z === undefined || road === undefined) return;
    const lower = (isWest ? walkHeight(x, z) : stefanikWalkRamp(x)) + FOOTWAY_LIFT - 0.01;
    const wallZ = road + 1.37, upper = Math.max(lower, top.at(x, wallZ) + 0.01);
    return { x, wallZ, walkZ: z - half + 0.1, lower, upper };
  };
  const curb = roadCode(0, false, 0, false, false, KIND.curb);
  const rail = roadCode(0, false, 0, false, false, KIND.stairRail), iron = hex('#42544b'), railHeight = 1.035;
  type RailEnd = { x: number; z: number; y: number };
  const railSpan = (buf: Buf, a: RailEnd, b: RailEnd, t0: number, t1: number, y0: number, y1: number) => {
    const [p, q, r, s] = [t0, t1].flatMap(t => {
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, y = a.y + (b.y - a.y) * t;
      return [y0, y1].map(h => buf.v(x, y + h, z, iron, 0, x, 1, rail, 1));
    });
    buf.idx.push(p, r, q, q, r, s, p, q, r, q, s, r);
  };
  // Západní spára začíná u rozpletu 1186241448, kde se vozovka oddělí od chodníku až na podklad.
  const startX = west ? westFrom : from;
  for (let x = Math.floor(startX); x < to; x++) {
    const a = section(Math.max(x, startX)), b = section(Math.min(x + 1, to));
    if (!a || !b) continue;
    const buf = bufs[quad(a.x, a.walkZ)];
    const [p, q, r, t] = [a, b].flatMap(({ x, wallZ, walkZ, lower }) => [wallZ - 0.08, walkZ]
      .map(z => buf.v(x, lower, z, C.paving, x, z, 50, code, 0)));
    buf.idx.push(p, q, r, r, q, t);
    if (a.upper <= a.lower + 0.005 && b.upper <= b.lower + 0.005) continue;
    const lowCurb = a.x >= 292;
    const [loA, hiA, loB, hiB] = [a, b].flatMap(({ x, wallZ, lower, upper }) => [lower - 0.025, upper]
      .map(y => buf.v(x, y, wallZ, lowCurb ? C.curb : C.wall, PLAIN_FACE, x, 1, lowCurb ? curb : STONE_WALL, 1)));
    buf.idx.push(loA, loB, hiA, hiA, loB, hiB);
    // Jen u nejvyššího konce umožnila svislá opěra pád přes 1,5 m.
    const guarded = a.x < 268, rise = guarded ? railHeight : 0;
    inp.banks?.push(a.x, a.wallZ, b.x, b.wallZ, Math.min(a.lower, b.lower) - 0.025, a.upper + rise, b.upper + rise);
    if (!guarded) continue;
    const start = { x: a.x, z: a.wallZ, y: a.upper }, end = { x: b.x, z: b.wallZ, y: b.upper };
    const strip = (l: number, r: number, lo: number, hi: number) => railSpan(buf, start, end, l, r, lo, hi);
    strip(0, 1, 0.97, railHeight);
    strip(0, 1, 0.19, 0.235);
    strip(0, 0.07, 0, railHeight);
    if (b.x === 268) strip(0.93, 1, 0, railHeight);
    if (!west && a.x === from) {
      // Na západním čele je pod dlažbou nižší terén. Příčná zábrana končí před původním chodníkem.
      const west = { ...start, y: a.lower }, walkEnd = { ...west, z: a.walkZ - 0.12 };
      railSpan(buf, west, walkEnd, 0, 1, 0.97, railHeight);
      railSpan(buf, west, walkEnd, 0, 1, 0.19, 0.235);
      railSpan(buf, west, walkEnd, 0.96, 1, 0, railHeight);
      inp.banks?.push(west.x, west.z, walkEnd.x, walkEnd.z, west.y - 0.025, west.y + railHeight, walkEnd.y + railHeight);
    }
  }

  // Úzká spára mezi jízdními pásy 115721668 a 998180851 u jejich rozpletu.
  const north = inp.roads.find(r => r.id === 115721668), south = inp.roads.find(r => r.id === 998180851);
  const next = inp.roads.find(r => r.id === 904197386), height = inp.street?.(998180851);
  if (!north || !south || !next || !height) return;
  const asphalt = roadCode(0, false, 0, false, false, KIND.carriage);
  const seam = (x: number) => {
    const southLane = x <= south.p[south.p.length - 2] ? south : next;
    const northZ = axis(north.p, x), southZ = axis(southLane.p, x);
    if (northZ === undefined || southZ === undefined) return;
    const overlap = 0.15;
    const z0 = northZ + north.w / 2 - overlap, z1 = southZ - southLane.w / 2 + overlap;
    if (z0 < z1) return { x, z0, z1 };
  };
  for (let x = 275; x < 293; x += 0.25) {
    const a = seam(x), b = seam(x + 0.25);
    if (!a || !b) continue;
    const buf = bufs[quad(a.x, a.z0)];
    const v = (x: number, z: number) => buf.v(x, height(x, z) + FILL_LIFT, z, C.asphaltMajor, x, z, 50, asphalt, 0);
    const [p, q, r, t] = [a, b].flatMap(({ x, z0, z1 }) => [v(x, z0), v(x, z1)]);
    buf.idx.push(p, q, r, r, q, t);
  }
}

/** Podlaha pod ulicí v zářezu je dlažba s bitem 8: není to ulice, obrubníky ani parkování s ní nepočítají. */
export const STREET_FLOOR = roadCode(0, true, 0, false, false, KIND.nonAsphalt);
/** Podlaha pod ulicí v zářezu, pod všemi pásy. */
function floorUnder(bufs: Buf[], quad: (x: number, z: number) => number, inp: RoadTileInput): void {
  if (!inp.grid?.cut) return;
  for (const t of cutFloor(inp.grid, inp.rect)) {
    const buf = bufs[quad((t[0] + t[3] + t[6]) / 3, (t[2] + t[5] + t[8]) / 3)];
    buf.idx.push(...[0, 3, 6].map((k) => buf.v(t[k], t[k + 1], t[k + 2], C.asphalt, 0, 0, 50, STREET_FLOOR, 0)));
  }
}

/** pás přes body (přechod, stopčára): pruh šířky w podél úsečky (ax,az)→(bx,bz) */
function quadStrip(bufs: Buf[], quad: (x: number, z: number) => number, ax: number, az: number, bx: number, bz: number, w: number, lift: number, color: RGB, code: number, height: (x: number, z: number) => number, fine: number[] = []): void {
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 0.1) return;
  const pts = [ax, az, bx, bz];
  const smp = samplePolyline(pts, fine, height);
  strip(bufs, quad, smp, (fine.length ? [-1, 0, 1] : [-1, 1]).map((k) => ({ u: k * w / 2, lift })), color, w / 2, code, height);
}

/** o kolik leží vozovka hlavních ulic nad terénem; pás trati je pak TRAM_LIFT − PAVING_LIFT nad ní */
const PAVING_LIFT = carriageLift('secondary');

/** výškový rozdíl dvou ulic vedle sebe (m) */
const OTHER_STREET = 1.5;

/** okolí 0,4 m, ve kterém se hledá hřeben zvednuté vozovky */
const RIDGE = Array.from({ length: 8 }, (_, k) => [Math.cos(k * Math.PI / 4) * 0.4, Math.sin(k * Math.PI / 4) * 0.4] as const);

/** horní plocha hotové vozovky v okolí kolejí a značení (trojúhelníky v buňkách 5 m), mimo ni −∞ */
class PavingTop {
  private cells = new Map<number, number[]>();
  /** vrcholy a trojúhelníky vozovky, jak byla hotová: pozdější ořez (ostrůvky, Kampa) dá pásům nové pole indexů */
  private bufs: readonly { pos: number[]; idx: number[] }[];
  constructor(bufs: readonly Buf[], lines: readonly ArrayLike<number>[],
    points: readonly (readonly { x: number; z: number; w?: number; u1?: number }[])[] = [], kinds = DRIVEN) {
    this.bufs = bufs.map((b) => ({ pos: b.pos, idx: b.idx }));
    const want = (x: number, z: number, r: number) => {
      for (let i = Math.floor((x - r) / 5); i <= (x + r) / 5; i++) for (let j = Math.floor((z - r) / 5); j <= (z + r) / 5; j++) this.cells.set(i * 1e5 + j, []);
    };
    for (const p of lines) for (let k = 0; k + 3 < p.length; k += 2) {
      const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], n = Math.ceil(Math.hypot(dx, dz) / 4) || 1;
      for (let i = 0; i <= n; i++) want(p[k] + dx * i / n, p[k + 1] + dz * i / n, 2.5);
    }
    for (const list of points) for (const p of list) want(p.x, p.z, Math.max(3, (p.w ?? 0) / 2 + 1.7, Math.abs(p.u1 ?? 0) + 0.5));
    if (this.cells.size) bufs.forEach((b, q) => {
      const P = b.pos, I = b.idx;
      for (let t = 0; t < I.length; t += 3) {
        const kind = b.road[I[t] * 4 + 3] >> 8;
        if (!kinds.has(kind)) continue;
        const [i0, i1, i2] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3];
        const x0 = Math.min(P[i0], P[i1], P[i2]), x1 = Math.max(P[i0], P[i1], P[i2]), z0 = Math.min(P[i0 + 2], P[i1 + 2], P[i2 + 2]), z1 = Math.max(P[i0 + 2], P[i1 + 2], P[i2 + 2]);
        for (let i = Math.floor(x0 / 5); i <= x1 / 5; i++) for (let j = Math.floor(z0 / 5); j <= z1 / 5; j++) this.cells.get(i * 1e5 + j)?.push(q, t);
      }
    });
  }
  at(x: number, z: number): number {
    const list = this.cells.get(Math.floor(x / 5) * 1e5 + Math.floor(z / 5));
    let y = -Infinity;
    if (list) for (let k = 0; k < list.length; k += 2) {
      const { pos: P, idx: I } = this.bufs[list[k]], t = list[k + 1], a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const bx = P[b] - P[a], bz = P[b + 2] - P[a + 2], cx = P[c] - P[a], cz = P[c + 2] - P[a + 2], d = bx * cz - cx * bz;
      if (Math.abs(d) < 1e-9) continue;
      const v = ((x - P[a]) * cz - cx * (z - P[a + 2])) / d, w = (bx * (z - P[a + 2]) - (x - P[a]) * bz) / d;
      if (v >= -1e-6 && w >= -1e-6 && v + w <= 1 + 1e-6) y = Math.max(y, P[a + 1] + v * (P[b + 1] - P[a + 1]) + w * (P[c + 1] - P[a + 1]));
    }
    return y;
  }
}

/** místa po 0,5 m, kde se vozovka zvednutá nad terén láme pod osou koleje nebo pod kolejnicemi: tam potřebuje pás trati vzorek */
function raisedBends(p: ArrayLike<number>, ground: (x: number, z: number) => number, road: (x: number, z: number) => number): number[] {
  const out: number[] = [], last = [[0, 0], [0, 0], [0, 0]];
  let s0 = 0, i = 0;
  for (let k = 0; k + 3 < p.length; k += 2) {
    const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], len = Math.hypot(dx, dz);
    if (!len) continue;
    for (; i / 2 <= s0 + len; i++) {
      const t = (i / 2 - s0) / len;
      let bend = 0;
      last.forEach((h, c) => {
        const u = (c - 1) * 0.72, x = p[k] + dx * t - dz / len * u, z = p[k + 1] + dz * t + dx / len * u, y = road(x, z);
        if (Math.max(h[1], y) > ground(x, z) + 0.02) bend = Math.max(bend, Math.abs(h[0] - 2 * h[1] + y));
        h[0] = h[1]; h[1] = y;
      });
      if (i > 1 && bend > 0.04) out.push(i / 2 - 1, (i - 1) / 2, i / 2);
    }
    s0 += len;
  }
  return out;
}

/** trať vzhledem k vozovce: samostatné těleso (štěrk nebo tráva), ve vozovce asfalt nebo kostky */
/** koleje mimo nádraží, které se kreslí stejně jako kolejiště (konce mostů) */
const paintedRails = new Set(painted.ids);
/** Bod lomené čáry ve staničení `s`. */
function pointAt(p: ArrayLike<number>, s: number): [number, number] {
  let i = 2, at = 0, len = Math.hypot(p[2] - p[0], p[3] - p[1]);
  while (i + 2 < p.length && at + len < s) { at += len; i += 2; len = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); }
  const t = Math.max(0, Math.min(1, (s - at) / (len || 1)));
  return [p[i - 2] + (p[i] - p[i - 2]) * t, p[i - 1] + (p[i + 1] - p[i - 1]) * t];
}

export const TRACK = { ballast: 0, road: 1, sett: 2, grass: 3 } as const;

/** konec vozovky uvnitř průběžné ulice s jiným povrchem: délka `d` od konce, výška 3 cm pod tou ulicí (pásy se podle terénu liší o centimetr) a její třída */
interface SideEnd { d: number; lift: number; rank: number }
interface SideEnds { start?: SideEnd; end?: SideEnd }

/**
 * Vozovky, které ústí do průběžné ulice s jiným povrchem (dlážděná boční do asfaltové hlavní). Pás vede v datech až k její
 * ose a bez úpravy by v ní končil obdélníkem. Kde ulice stejným povrchem pokračuje naproti, zůstane křižovatka její.
 */
function sideEnds(inp: RoadTileInput, pavedLinks: ReadonlySet<number>): Map<RoadRec, SideEnds> {
  interface Arm { r: RoadRec; dx: number; dz: number; surf: number; rank: number; end?: 'start' | 'end' }
  const nodes = new Map<number, Arm[]>(), out = new Map<RoadRec, SideEnds>();
  for (const r of inp.roads) {
    const a = inp.way(r.id), cls = a?.cls ?? r.t, p = r.p, n = p.length;
    if (r.bridge || r.tunnel || n < 4 || !CARRIAGE.has(cls)) continue;
    const surf = pavedLinks.has(r.id) ? 1 : a?.surf ?? 0, rank = rankOf(cls);
    for (let k = 0; k + 1 < n; k += 2) {
      const key = coordKey(p[k], p[k + 1]);
      if (!inp.junctions.has(key)) continue;
      const list = nodes.get(key) ?? [];
      for (const to of [k - 2, k + 2]) if (to >= 0 && to < n) {
        const dx = p[to] - p[k], dz = p[to + 1] - p[k + 1], l = Math.hypot(dx, dz) || 1;
        list.push({ r, dx: dx / l, dz: dz / l, surf, rank, end: k === 0 ? 'start' : k === n - 2 ? 'end' : undefined });
      }
      nodes.set(key, list);
    }
  }
  const across = (a: Arm, b: Arm) => a.dx * b.dx + a.dz * b.dz < -0.7;
  for (const arms of nodes.values()) for (const me of arms) {
    if (!me.end || arms.some((o) => o !== me && o.surf === me.surf && across(o, me))) continue;
    const main = arms.find((o) => o !== me && o.surf !== me.surf && o.rank > 0 && o.rank >= me.rank && arms.some((q) => q !== me && q !== o && q.surf === o.surf && across(q, o)));
    if (!main) continue;
    const sin = Math.max(0.35, Math.abs(main.dx * me.dz - main.dz * me.dx)), d = main.r.w / 2 / sin + me.r.w / 2 * Math.sqrt(1 - sin * sin) / sin + 0.5;
    const e = out.get(me.r) ?? {};
    e[me.end] = { d, lift: 0.01 + main.rank * 0.004, rank: main.rank };
    out.set(me.r, e);
  }
  return out;
}

function endBreaks(p: ArrayLike<number>, e: SideEnds | undefined): number[] {
  if (!e) return [];
  let len = 0;
  for (let k = 2; k + 1 < p.length; k += 2) len += Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]);
  return [...(e.start ? [e.start.d] : []), ...(e.end ? [len - e.end.d] : [])];
}

/** úsečky vozovek dlaždice v mřížce 16 m: kde leží tramvajová trať ve vozovce a kde na samostatném tělese */
class CarriageIndex {
  private cells = new Map<number, number[]>();
  private key(i: number, j: number): number { return (i + 4096) * 8192 + (j + 4096); }
  add(p: ArrayLike<number>, hw: number, sett: boolean): void {
    for (let k = 0; k + 3 < p.length; k += 2) {
      const ax = p[k], az = p[k + 1], bx = p[k + 2], bz = p[k + 3];
      const i0 = Math.floor((Math.min(ax, bx) - hw) / 16), i1 = Math.floor((Math.max(ax, bx) + hw) / 16);
      const j0 = Math.floor((Math.min(az, bz) - hw) / 16), j1 = Math.floor((Math.max(az, bz) + hw) / 16);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const kk = this.key(i, j);
        let c = this.cells.get(kk);
        if (!c) this.cells.set(kk, (c = []));
        c.push(ax, az, bx, bz, hw, sett ? 1 : 0);
      }
    }
  }
  /** TRACK.* pro bod osy koleje: ve vozovce, když osa leží do 2,5 m za okrajem vozovky. Pás koleje (±1,45 m)
   *  pak na vozovku navazuje nebo ji překrývá: trať u obrubníku nebo mezi dvěma jednosměrnými pásy, např. Karlovo
   *  náměstí (dlažba z asfaltu, od vozovky jen nízký obrubník). Samostatné těleso bývá dál od vozovky. */
  at(x: number, z: number, beyond = 2.5): number {
    const c = this.cells.get(this.key(Math.floor(x / 16), Math.floor(z / 16)));
    if (!c) return TRACK.ballast;
    let best: number = TRACK.ballast;
    for (let k = 0; k < c.length; k += 6) {
      const ax = c[k], az = c[k + 1], dx = c[k + 2] - ax, dz = c[k + 3] - az;
      const l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      if (Math.hypot(x - ax - dx * t, z - az - dz * t) > c[k + 4] + beyond) continue;
      if (c[k + 5]) return TRACK.sett;
      best = TRACK.road;
    }
    return best;
  }
}

/** druh trati po 2 m podél lomené čáry: `at(s)` a místa změny (zlomy vzorkování) */
export function trackStates(p: ArrayLike<number>, at: (x: number, z: number, dx: number, dz: number) => number): { at: (s: number) => number; breaks: number[] } {
  const st: number[] = [];
  const breaks: number[] = [];
  let s0 = 0;
  for (let k = 0; k + 3 < p.length; k += 2) {
    const ax = p[k], az = p[k + 1], bx = p[k + 2], bz = p[k + 3], len = Math.hypot(bx - ax, bz - az);
    while (st.length * 2 <= s0 + len) {
      const t = (st.length * 2 - s0) / (len || 1);
      st.push(at(ax + (bx - ax) * t, az + (bz - az) * t, bx - ax, bz - az));
    }
    s0 += len;
  }
  // ostrůvky do 8 m mezi úseky stejného druhu převezmou druh okolí (konec vozovky v křižovatce, mezera mezi pásy)
  for (let i = 1; i < st.length;) {
    let j = i;
    while (j < st.length && st[j] === st[i]) j++;
    // Nezatravnit přerušení travnatého pásu (zpevněný přejezd).
    if (st[i] !== st[i - 1] && j < st.length && st[j] === st[i - 1] && j - i <= 4 && st[i - 1] !== TRACK.grass) st.fill(st[i - 1], i, j);
    i = j;
  }
  for (let i = 1; i < st.length; i++) if (st[i] !== st[i - 1]) breaks.push(i * 2 - 1);
  return { at: (s) => st[Math.max(0, Math.min(st.length - 1, Math.round(s / 2)))] ?? TRACK.ballast, breaks };
}

/** polovina šířky pásu koleje a jeho barva podle povrchu trati */
const trackHalf = (st: number) => st === TRACK.grass ? 1.68 : st === TRACK.ballast ? 1.6 : BED;
const trackColor = (st: number) => st === TRACK.grass ? C.grassTrack : st === TRACK.ballast ? C.ballast : st === TRACK.sett ? C.sett : C.tram;

/** osy kolejí dál od sebe než součet polovin pásů se nepřekrývají (m) */
const RAIL_NEAR = 3;
/** o kolik se smí neuhlazená osa koleje zjednodušit (m): hrubší čára by z oblouků zase udělala lomené kusy */
const TRACK_EPS = 0.03;
/** body osy koleje pro kreslení: uhlazené osy (trackCurve.ts) už mají jen nutné body, další zjednodušení by je znovu zlomilo */
export const trackLine = (r: RailRec): ArrayLike<number> => isCurved(r) ? r.p : simplifyLine(r.p, TRACK_EPS);
/** pás kolem hlavy kolejnice (m od osy koleje; rozchod 1 435 mm) a jeho výška nad pásem trati. Jen hlava se žlábkem:
 * širší pás by u výhybky svou dlažbou překryl sousední kolejnici a ta by končila naprázdno. Výška překoná rozdíl mezi pásy, které terén vzorkují každý jinde (1–2 cm). */
export const RAIL_HEAD = { from: 0.63, to: 0.77, lift: 0.03 };

/**
 * Úseky koleje po 1 m, kde se její pás kříží nebo sbíhá s pásem jiné koleje: pásy leží stejně vysoko, takže by dlažba
 * jednoho zakryla kolejnice druhého. Vrací null, když žádný není.
 */
export function railOverlaps(p: ArrayLike<number>, others: readonly ArrayLike<number>[]): { at: (s: number) => boolean; breaks: number[] } | null {
  const near = others.filter((q) => q !== p && boxesMeet(p, q, RAIL_NEAR));
  if (!near.length) return null;
  const on: boolean[] = [], breaks: number[] = [];
  let s0 = 0;
  for (let k = 0; k + 3 < p.length; k += 2) {
    const ax = p[k], az = p[k + 1], dx = p[k + 2] - ax, dz = p[k + 3] - az, len = Math.hypot(dx, dz);
    while (on.length <= s0 + len) {
      const t = (on.length - s0) / (len || 1), x = ax + dx * t, z = az + dz * t;
      on.push(near.some((q) => lineNear(q, x, z, RAIL_NEAR)));
    }
    s0 += len;
  }
  if (!on.includes(true)) return null;
  for (let i = 1; i < on.length; i++) if (on[i] !== on[i - 1]) breaks.push(i - 0.5);
  return { at: (s) => on[Math.max(0, Math.min(on.length - 1, Math.round(s)))], breaks };
}

/** délka, na které zvednutá hlava kolejnice sjede za koncem výhybky na úroveň pásu (m) */
const HEAD_RAMP = 5;
/** Podíl zvednutí hlavy (0 až 1) podle staničení: uvnitř souběhu 1, za jeho konci `breaks` klesá k nule. */
export function headRamp(breaks: readonly number[], at: (s: number) => boolean): { lift: (s: number) => number; breaks: number[] } {
  return {
    lift: (s) => at(s) ? 1 : Math.max(0, 1 - Math.min(Infinity, ...breaks.map((b) => Math.abs(s - b))) / HEAD_RAMP),
    breaks: breaks.map((b) => at(b + 0.25) ? b - HEAD_RAMP : b + HEAD_RAMP),
  };
}

/** Spojí koleje, které na sebe v uzlu navazují jako jediné dvě: pás pak v ohybu nemá klínovou mezeru.
 * Se `group` se spojí jen koleje téže skupiny a pole se zkracuje s čarami: po návratu `group[i]` patří k i-té čáře. */
export function joinTracks(tracks: readonly ArrayLike<number>[], group?: number[]): number[][] {
  const lines = tracks.map((p) => Array.from(p)), ends = new Map<number, number>();
  const key = (p: number[], tail: boolean) => (tail ? coordKey(p[p.length - 2], p[p.length - 1]) : coordKey(p[0], p[1]));
  // uzel uprostřed jiné koleje je výhybka, tam se nespojuje
  for (const p of lines) for (let i = 0; i < p.length; i += 2) { const k = coordKey(p[i], p[i + 1]); ends.set(k, (ends.get(k) ?? 0) + (i === 0 || i === p.length - 2 ? 1 : 2)); }
  const flip = (p: number[]) => { const out: number[] = []; for (let i = p.length - 2; i >= 0; i -= 2) out.push(p[i], p[i + 1]); return out; };
  for (let i = 0; i < lines.length; i++) for (let again = true; again;) {
    again = false;
    for (const tail of [true, false]) {
      const k = key(lines[i], tail);
      if (ends.get(k) !== 2) continue;
      const j = lines.findIndex((q, n) => n !== i && (key(q, true) === k || key(q, false) === k));
      if (j < 0 || group && group[j] !== group[i]) continue;
      const a = tail ? lines[i] : flip(lines[i]), b = key(lines[j], false) === k ? lines[j] : flip(lines[j]);
      // uzavřenou smyčku by zjednodušení čáry sesypalo do bodu a koleje by zmizely
      if (coordKey(a[0], a[1]) === coordKey(b[b.length - 2], b[b.length - 1])) continue;
      lines[i] = [...a, ...b.slice(2)]; lines.splice(j, 1); group?.splice(j, 1); if (j < i) i--;
      again = true; break;
    }
  }
  return lines;
}

/** Pás trati ve vozovce má půlšířku 1,45 m; na straně souběžné koleje s osou 2,6–3,3 m daleko sahá až k jejímu pásu,
 * aby škvírou mezi nimi neprosvítalo středové značení vozovky. */
const BED = 1.45, BED_WIDE = 1.65, BESIDE = { at: 2.95, r: 0.35 };

/** Strany koleje po 2 m, kde vedle leží souběžná kolej: bit 1 = vlevo, bit 2 = vpravo; mezery a kousky do 6 m se vyrovnají. */
export function railsBeside(p: ArrayLike<number>, others: readonly ArrayLike<number>[]): { at: (s: number) => number; breaks: number[]; kinds: number[] } | null {
  const near = others.filter((q) => q !== p && boxesMeet(p, q, BESIDE.at + BESIDE.r));
  if (!near.length) return null;
  const on: number[] = [], breaks: number[] = [];
  let s0 = 0;
  for (let k = 0; k + 3 < p.length; k += 2) {
    const ax = p[k], az = p[k + 1], dx = p[k + 2] - ax, dz = p[k + 3] - az, len = Math.hypot(dx, dz) || 1, rx = -dz / len * BESIDE.at, rz = dx / len * BESIDE.at;
    while (on.length * 2 <= s0 + len) {
      const t = (on.length * 2 - s0) / len, x = ax + dx * t, z = az + dz * t;
      on.push((near.some((q) => lineNear(q, x - rx, z - rz, BESIDE.r)) ? 1 : 0) | (near.some((q) => lineNear(q, x + rx, z + rz, BESIDE.r)) ? 2 : 0));
    }
    s0 += len;
  }
  for (const bit of [1, 2]) for (const want of [bit, 0]) for (let i = 1; i < on.length;) {
    let j = i;
    while (j < on.length && (on[j] & bit) === (on[i] & bit)) j++;
    if ((on[i] & bit) !== want && (on[i - 1] & bit) === want && j < on.length && j - i <= 3) for (let q = i; q < j; q++) on[q] ^= bit;
    i = j;
  }
  if (!on.some(Boolean)) return null;
  for (let i = 1; i < on.length; i++) if (on[i] !== on[i - 1]) breaks.push(i * 2 - 1);
  return { at: (s) => on[Math.max(0, Math.min(on.length - 1, Math.round(s / 2)))], breaks, kinds: [...new Set(on)] };
}

/** obal čáry; čáry se po načtení dlaždice nemění a porovnávají se každá s každou */
const boxes = new WeakMap<ArrayLike<number>, readonly [number, number, number, number]>();
function boxOf(a: ArrayLike<number>): readonly [number, number, number, number] {
  let b = boxes.get(a);
  if (!b) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < a.length; i += 2) { x0 = Math.min(x0, a[i]); x1 = Math.max(x1, a[i]); z0 = Math.min(z0, a[i + 1]); z1 = Math.max(z1, a[i + 1]); }
    boxes.set(a, b = [x0, x1, z0, z1]);
  }
  return b;
}

function boxesMeet(p: ArrayLike<number>, q: ArrayLike<number>, r: number): boolean {
  const a = boxOf(p), b = boxOf(q);
  return a[0] < b[1] + r && b[0] < a[1] + r && a[2] < b[3] + r && b[2] < a[3] + r;
}

/** Je bod blíž než `r` od lomené čáry? Ptá se na něj každý metr trati, proto bez odmocnin a s koncem u prvního blízkého úseku. */
function lineNear(q: ArrayLike<number>, x: number, z: number, r: number): boolean {
  for (let i = 2; i < q.length; i += 2) {
    const ax = q[i - 2] - x, az = q[i - 1] - z, bx = q[i] - x, bz = q[i + 1] - z;
    if ((ax > r && bx > r) || (ax < -r && bx < -r) || (az > r && bz > r) || (az < -r && bz < -r)) continue;
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, -(ax * dx + az * dz) / (dx * dx + dz * dz || 1)));
    const ex = ax + dx * t, ez = az + dz * t;
    if (ex * ex + ez * ez < r * r) return true;
  }
  return false;
}

interface TrimmedWalk {
  bufs: Buf[]; quad: (x: number, z: number) => number; H: (x: number, z: number) => number;
  axes: TrackAxes; stops: readonly { x: number; z: number }[];
  line: ArrayLike<number>; sg: 1 | -1; hw: number; sw: number; lift: number; top: number; code: number;
  /** jednosměrný pás a příčný střed krajního pruhu na této straně (m) */
  oneway: boolean; lane: number;
  /** ulice na této straně chodník nemá, nakreslí se jen nástupní ostrůvek u těchto zastávek [x, z, směr] */
  islandAt?: number[][];
  /** staničení přechodů přes tuto silnici: ostrůvek i dělicí pás u kolejí v nich má snížený obrubník */
  dips?: number[];
  /** bod leží v jiné vozovce (rozdvojená silnice), ostrůvek tam nepatří */
  taken?: (x: number, z: number) => boolean;
  skip: (s0: number, s1: number) => boolean; breaks: number[]; joins: (WayJoin | undefined)[];
  /** ostré rohy křižovatek; `only` = nakreslit jen je, zbytek má souvislý pás */
  corners: readonly WalkCorner[]; only?: boolean;
}
const FOOTWAYS = new Set<string>(['footway', 'path', 'pedestrian', 'steps', 'cycleway']);
/** kratší kus ostrůvku se nekreslí, zbyl by z něj jen útržek dlažby ve vozovce (m) */
const ISLAND_MIN_RUN = 4;
/** o kolik může dělicí ostrůvek přesahovat konce nástupiště (m) */
const ISLAND_TAIL = 14;
/** snížený obrubník ostrůvku v přechodu: poloviční délka, náběh a výška nad vozovkou (m) */
const DIP = { half: 1.7, ramp: 0.7, lip: 0.02 };
/** vodicí pás pro nevidomé na ostrůvku u zastávky: od hrany u koleje a šířka (m) */
const TACTILE = { from: 0.15, width: 0.32 };

/** leží bod na pásu do `hw` od čáry? Za jejím koncem už ne, tam pás silnice končí rovně */
function overStrip(p: ArrayLike<number>, x: number, z: number, hw: number): boolean {
  for (let k = 0; k + 3 < p.length; k += 2) {
    const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], len = Math.hypot(dx, dz), px = x - p[k], pz = z - p[k + 1];
    if (len > 0 && Math.abs(px * dz - pz * dx) < hw * len && px * dx + pz * dz >= 0 && px * dx + pz * dz <= len * len) return true;
  }
  return false;
}

/** staničení bodů, které leží na čáře (přechody v uzlech silnice) */
function stationsOn(p: ArrayLike<number>, points: readonly { x: number; z: number }[]): number[] {
  const out: number[] = [];
  let s = 0;
  for (let k = 0; k + 3 < p.length; k += 2) {
    const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], len = Math.hypot(dx, dz);
    if (len > 0) for (const q of points) {
      const t = ((q.x - p[k]) * dx + (q.z - p[k + 1]) * dz) / (len * len);
      if (t >= 0 && t <= 1 && Math.hypot(q.x - p[k] - dx * t, q.z - p[k + 1] - dz * t) < 0.15) out.push(s + len * t);
    }
    s += len;
  }
  return out;
}

/**
 * Chodník jedné strany silnice zúžený tak, aby nezakryl koleje vedle ní ani vozovku v ostrém rohu křižovatky. Vrací false, když do průjezdu nezasahuje
 * (kreslí se obvyklým souvislým pásem).
 */
function trimmedWalk(w: TrimmedWalk): boolean {
  const { bufs, quad, H, axes, sg, hw, sw, lift, top, code, corners } = w;
  const cornerAt = (s: number) => corners.find((c) => s > c.from - 0.01 && s < c.to + 0.01);
  if (w.islandAt && !w.islandAt.length) return false;
  const at = (a: Sample, u: number): Point => [a.x + a.rx * u * a.m * sg, a.z + a.rz * u * a.m * sg];
  const middle = hw + sw / 2, close = sw / 2 + 3;
  // body po 2 m jen tam, kde je kolej poblízku
  const fine: number[] = [];
  let len = 0, next = 2;
  for (let i = 2; i < w.line.length; i += 2) {
    const ax = w.line[i - 2], az = w.line[i - 1], dx = w.line[i] - ax, dz = w.line[i + 1] - az, l = Math.hypot(dx, dz);
    for (; next < len + l; next += 2) {
      const t = (next - len) / l;
      if (axes.distance(ax + dx * t - dz / l * middle * sg, az + dz * t + dx / l * middle * sg) < close + 2) fine.push(next);
    }
    len += l;
  }
  if (!fine.length && !w.only) return false;
  const dips = w.dips ?? [], breaks = dips.length ? [...w.breaks, ...dips.flatMap((v) => [v - DIP.half - DIP.ramp, v - DIP.half, v + DIP.half, v + DIP.half + DIP.ramp].filter((q) => q > 0 && q < len))] : w.breaks;
  // ostrůvek sahá až těsně ke konci silnice, i když samotný konec už leží v širší navazující vozovce
  if (w.islandAt) fine.push(0.05, 0.15, 0.4, len - 0.4, len - 0.15, len - 0.05);
  const all = samplePolyline(w.line, [...breaks, ...fine], H, 12, 0.025, w.joins);
  /** výška plochy ostrůvku ve vzorku: v přechodu skoro v úrovni vozovky */
  const low0 = Math.max(lift + DIP.lip, CROSSING_LIFT + 0.025), topAt = (a: Sample, r: WalkSpan) => {
    let k = 1;
    if (!r.far) return top;
    for (const v of dips) k = Math.min(k, Math.max(0, (Math.abs(a.s - v) - DIP.half) / DIP.ramp));
    return k === 1 ? top : low0 + (top - low0) * k;
  };
  const stopAt = (a: Sample) => w.stops.some((q) => Math.hypot(q.x - a.x, q.z - a.z) < STOP_NEAR);
  // i v půli cesty k sousedním vzorkům, aby přímá hrana mezi nimi neuřízla oblouk koleje
  const mid = (a: Sample, b: Sample | undefined, u: number) => {
    if (!b) return Infinity;
    const p = at(a, u), q = at(b, u);
    return axes.distance((p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
  };
  const reach = stopReach(hw, w.lane);
  // útržek nástupiště mezi obyčejným chodníkem (kousek vodicího pásu trčící ke koleji) se nedělá; u konce silnice může pokračovat další
  const near = w.islandAt ? [] : all.map(stopAt);
  for (let i = 0; i < near.length; i++) if (near[i]) {
    let j = i;
    while (near[j + 1]) j++;
    if (i > 0 && j + 1 < near.length && all[j].s - all[i].s < ISLAND_MIN_RUN) near.fill(false, i, j + 1);
    i = j;
  }
  const wide = all.map((a, i) => {
    if (w.islandAt) {
      // za konci nástupiště pokračuje dělicí ostrůvek bez vodicího pásu, dokud není užší než GAP_FILL: tam ho nahradí asfalt
      const [x, z] = at(a, hw), beside = (more: number) => w.islandAt!.some(([sx, sz, h]) => besidePlatform(sx, sz, h, a.x, a.z, x, z, more)), stop = beside(0);
      const span = stop || beside(ISLAND_TAIL) ? gapIsland(hw, (u) => Math.min(axes.distance(...at(a, u)), mid(a, all[i - 1], u), mid(a, all[i + 1], u))) : null;
      return { stop, span: span && (!stop && span.u1 - hw < GAP_FILL + TRACK_EDGE - PLATFORM_GAUGE || w.taken && [span.u0 + 0.1, (span.u0 + span.u1) / 2, span.u1].some((u) => w.taken!(...at(a, u)))) ? null : span };
    }
    const stop = near[i], free = axes.distance(...at(a, middle)) > close;
    return { stop, span: walkSpan(hw, sw, (u) => free ? Infinity : Math.min(axes.distance(...at(a, u)), mid(a, all[i - 1], u), mid(a, all[i + 1], u)), { stop, oneway: w.oneway, reach }) };
  });
  if (w.islandAt) for (let i = 0, k = 0; i <= all.length; i++) {
    // souvislý kus končí tam, kde chybí šířka, nebo v křižovatce
    if (i < all.length && wide[i].span && !(i > k && w.skip(all[i - 1].s, all[i].s))) continue;
    if (i > k && all[i - 1].s - all[k].s < ISLAND_MIN_RUN) for (let n = k; n < i; n++) wide[n].span = null;
    k = i < all.length && wide[i].span ? i : i + 1;
  }
  if (wide.every(({ span }) => !span)) return !w.islandAt;
  if (!w.only && wide.every(({ span }) => span && !span.near && !span.far)) return false;
  // uříznutí podél hrany sousední vozovky
  const cut = all.map((a, i) => {
    const c = cornerAt(a.s), s = wide[i].span;
    if (!c || !s) return false;
    const rest = c.beyond && a.s > c.beyond[0] - 0.02 && a.s < c.beyond[1] - 0.02 ? null : clipWalk(s.u0, s.u1, (u) => c.driven(...at(a, u)));
    if (rest && rest.u0 === s.u0 && rest.u1 === s.u1) return false;
    wide[i].span = rest && { ...s, ...rest };
    return !!rest && rest.u1 < s.u1;
  });
  // doplněné body, které leží na přímce mezi sousedy (i výškou), nic nepřidají
  const extra = new Set(fine.map((v) => Math.round(v * 100)));
  const keep = [0], ground = all.map((a) => H(...at(a, middle)));
  for (let i = 1; i < all.length; i++) {
    const k = keep[keep.length - 1], drop = i + 1 < all.length && extra.has(Math.round(all[i].s * 100)) && all[i].m === 1 && all[i + 1].s - all[k].s <= 12 && !breaks.some((v) => Math.abs(v - all[i].s) < 0.01);
    const fits = (n: number) => {
      const a = wide[k], b = wide[i + 1], c = wide[n], t = (all[n].s - all[k].s) / (all[i + 1].s - all[k].s);
      return !!a.span && !!b.span && !!c.span && a.stop === c.stop && b.stop === c.stop && a.span.far === c.span.far && b.span.far === c.span.far &&
        Math.abs(ground[k] + (ground[i + 1] - ground[k]) * t - ground[n]) < 0.025 &&
        a.span.near === c.span.near && b.span.near === c.span.near &&
        Math.abs(a.span.u0 + (b.span.u0 - a.span.u0) * t - c.span.u0) < 0.051 && Math.abs(a.span.u1 + (b.span.u1 - a.span.u1) * t - c.span.u1) < 0.051;
    };
    if (drop && Array.from({ length: i - k }, (_, n) => k + 1 + n).every(fits)) continue;
    keep.push(i);
  }
  const smp = keep.map((i) => all[i]), spans = keep.map((i) => wide[i]), cuts = keep.map((i) => cut[i]);
  const curb = roadCode(0, false, 0, false, false, KIND.curb), full = hw + sw;
  /** čtyřúhelník mezi vzorky: (u, výška) dvou hran; rub se nekreslí, pořadí podle strany silnice */
  const face = (a: Sample, b: Sample, p: [number, number, number, number], q: [number, number, number, number], c: RGB, kind: number) => {
    const [ax, az] = at(a, p[0]), [bx, bz] = at(b, p[2]), buf = bufs[quad((ax + bx) / 2, (az + bz) / 2)];
    const v = (s: Sample, u: number, y: number) => { const [x, z] = at(s, u); return buf.v(x, H(x, z) + y, z, c, u * sg, s.s, full, kind, 1); };
    const i0 = v(a, p[0], p[1]), i1 = v(a, q[0], q[1]), j0 = v(b, p[2], p[3]), j1 = v(b, q[2], q[3]);
    if (sg > 0) buf.idx.push(i0, i1, j0, i1, j1, j0); else buf.idx.push(i0, j0, i1, i1, j0, j1);
  };
  const flat = (a: Sample, b: Sample, s: WalkSpan, t: WalkSpan, from: number, to: number, c: RGB, kind: number) =>
    face(a, b, [s.u0 + (s.u1 - s.u0) * from, topAt(a, s), t.u0 + (t.u1 - t.u0) * from, topAt(b, t)], [s.u0 + (s.u1 - s.u0) * to, topAt(a, s), t.u0 + (t.u1 - t.u0) * to, topAt(b, t)], c, kind);
  for (let i = 0; i + 1 < smp.length; i++) {
    const a = smp[i], b = smp[i + 1], s = spans[i].span, t = spans[i + 1].span;
    const corner = cornerAt((a.s + b.s) / 2);
    if (!s || !t || w.skip(a.s, b.s) || (w.only && !corner)) continue;
    // špička v ostrém rohu se zužuje do bodu, jinde by úzký zbytek byl jen střep
    if (corner ? Math.max(s.u1 - s.u0, t.u1 - t.u0) < 0.3 : Math.min(s.u1, t.u1) - Math.max(s.u0, t.u0) < 0.3) continue;
    // hrana u koleje: kámen, u zastávky i vodicí pás; jinak dlažba přes celou šířku
    const island = spans[i].stop && spans[i + 1].stop && s.far && t.far;
    if (island) {
      const w0 = Math.min(s.u1 - s.u0, t.u1 - t.u0), e0 = 1 - TACTILE.from / w0, e1 = 1 - (TACTILE.from + TACTILE.width) / w0;
      flat(a, b, s, t, 0, e1, C.sidewalk, code);
      flat(a, b, s, t, e1, e0, MAIN_PLATFORM.tactile, curb);
      flat(a, b, s, t, e0, 1, MAIN_PLATFORM.stone, curb);
    } else flat(a, b, s, t, 0, 1, C.sidewalk, code);
    // obrubník k vozovce a u zúženého chodníku i ke koleji
    const low = s.near || t.near ? 0 : lift;
    face(a, b, [s.u0, low, t.u0, low], [s.u0, topAt(a, s), t.u0, topAt(b, t)], C.curb, curb);
    if (s.far || t.far || cuts[i] || cuts[i + 1]) face(a, b, [s.u1, topAt(a, s), t.u1, topAt(b, t)], [s.u1, 0, t.u1, 0], C.curb, curb);
    // čela na koncích ostrůvku
    const open = (k: number) => { const q = spans[k]?.span; return !q || k <= 0 || k >= smp.length - 1; };
    if ((s.far || t.far) && (open(i - 1) || open(i + 2))) {
      const cap = (e: Sample, r: WalkSpan, back: boolean) => {
        const [x0, z0] = at(e, r.u0), [x1, z1] = at(e, r.u1), buf = bufs[quad((x0 + x1) / 2, (z0 + z1) / 2)];
        const v = (x: number, z: number, y: number, u: number) => buf.v(x, H(x, z) + y, z, C.curb, u, e.s, full, curb, 1);
        const p0 = v(x0, z0, 0, 0), p1 = v(x1, z1, 0, 1), q0 = v(x0, z0, topAt(e, r), 0), q1 = v(x1, z1, topAt(e, r), 1);
        if (back === sg > 0) buf.idx.push(p0, q0, p1, p1, q0, q1); else buf.idx.push(p0, p1, q0, p1, q1, q0);
      };
      if (open(i - 1)) cap(a, s, true);
      if (open(i + 2)) cap(b, t, false);
    }
  }
  return true;
}

/** užší mezera mezi vozovkou a kolejí nebo mezi dvěma kolejemi se zalije povrchem vedle, širší je nástupiště nebo dlažba (m) */
const GAP_FILL = 1.1;
/** okraj asfaltového nebo dlážděného pásu koleje od její osy (m) */
const TRACK_EDGE = 1.45;
/** polovina šířky zapsaná do atributu výplně: kraj výplně není kraj vozovky */
const FILL_HW = 50;
/** šířka mezery od `u0` ven k pásu nejbližší koleje (m), 0 = navazuje, Infinity = do `max` žádný není */
function gapTo(near: (u: number) => number, u0: number, max: number): number {
  const STEP = 0.1;
  for (let g = 0; g <= max + 1e-6; g += STEP) if (near(u0 + g) <= TRACK_EDGE) return g;
  return Infinity;
}
/** ploché čtyřúhelníky v mezeře podél čáry: `gap(vzorek, strana)` dá šířku nebo null, `emit` nakreslí kus od u0 po u0 + šířka */
function fillAlong(line: ArrayLike<number>, H: (x: number, z: number) => number, breaks: number[], near: (x: number, z: number, dx: number, dz: number) => boolean, gap: (a: Sample, sg: 1 | -1) => number | null, emit: (a: Sample, b: Sample, ga: number, gb: number, sg: 1 | -1) => void): void {
  const at: number[] = [];
  let len = 0, next = 1, hit = false;
  for (let i = 2; i < line.length; i += 2) {
    const ax = line[i - 2], az = line[i - 1], dx = line[i] - ax, dz = line[i + 1] - az, l = Math.hypot(dx, dz);
    for (; next < len + l; next++) { const t = (next - len) / l; if (near(ax + dx * t, az + dz * t, dx / l, dz / l)) { at.push(next); hit = true; } }
    len += l;
  }
  if (!hit) return;
  const smp = samplePolyline(line, [...breaks, ...at].sort((a, b) => a - b), H, 1000, 1000);
  for (const sg of [1, -1] as const) {
    const g = smp.map((a) => gap(a, sg));
    for (let k = 0; k + 1 < smp.length; k++) if (g[k] !== null && g[k + 1] !== null && smp[k + 1].s - smp[k].s < 2.5) emit(smp[k], smp[k + 1], g[k]!, g[k + 1]!, sg);
  }
}

interface PlatformPatch { profile: PlatformProfile; rec: PlatformRec; top: number; emit?: boolean }
interface Cut { p: Point[]; box: Bounds }
/** povrch vozovky (asfalt a dlažba, ostatní zpevněné plochy) */
const DRIVEN: ReadonlySet<number> = new Set([KIND.carriage, KIND.nonAsphalt]);
/** pěší cesty a schody */
const WALKED: ReadonlySet<number> = new Set([KIND.footway, KIND.pedestrian]);

/** povrchy ulic, které nesmějí překrýt předmostí Palackého: má vlastní asfalt, chodník a koleje mostovky */
const UNDER_APRON: ReadonlySet<number> = new Set([KIND.carriage, KIND.nonAsphalt, KIND.sidewalk, KIND.curb, KIND.footway, KIND.pedestrian, KIND.mosaic]);

/** Půdorys předmostí; u mostu o kus za jeho začátek, u náměstí o 5 cm uvnitř, ať na hraně nezůstane spára. */
export function palackehoApronCut(): Point[] {
  const { near: [, , w0], far: [s1, , w1] } = PALACKEHO_APRON, f = PALACKEHO_FRAME;
  return [[0.1, -w0], [0.1, w0], [s1 + 0.05, w1], [s1 + 0.05, -w1]].map(([s, o]) => { const p = f.at(s, o); return [p.x, p.z] as Point; });
}

const WALK_TOP = 0.18;
const PLATFORM_PAD = 10;
const PLATFORM_DATA = platforms.entries.map(rec => ({ rec, box: bounds(pointsOf(rec.p)) }));
const curbCode = roadCode(0, false, 0, false, false, KIND.curb);
// Souvislý povrch bez metrových spár obrubníku. Spodní bit je u obrub volný.
export const CONTINUOUS_CURB = curbCode | 1;
const MAIN_PLATFORM = { bottom: 0.012, tactile: hex('#8f5d50'), stone: hex('#bdb5aa') };

const bandQuads = (a: Point[], b: Point[]): Point[][] =>
  a.slice(1).map((p, i) => [a[i], p, b[i + 1], b[i]]);

// Ověřená jižní hrana Veletržního paláce pokračuje přes šev dvou dlaždic. Stejné odsazení
// v obou workerech umožní odečíst staré pásy na obou stranách švu; šířka chybí v OSM.
const EDGE_OFFSETS = new Map([[486034051, 2.4]]); // znaménko podle směru OSM cesty

/** N09: západní chodník mezi Veletržní a vjezdem k paláci. Značka `sidewalk=separate`:
 *  hrana se odvozuje od vozovky včetně stání, nikoli od osy pěší cesty v předpolí paláce. */
const VELETRZNI_FRONTAGE = new Set([546308308, 1318138089]);

/** Odečte plochy `cuts` od pásů; `only` = jen od těchto druhů. */
function clipRoadSurfaces(buf: Buf, cuts: Cut[], height: RoadTileInput['height'], only?: ReadonlySet<number>): void {
  if (!cuts.length) return;
  const cutBox = bounds(cuts.flatMap(c => c.p));
  const idx = buf.idx, base = buf.base;
  buf.idx = [];
  type V = { p: Point; weights: [number, number, number] };
  for (let i = 0; i < idx.length; i += 3) {
    if (i === base) buf.base = buf.idx.length;
    const ids = [idx[i], idx[i + 1], idx[i + 2]];
    const kind = buf.road[ids[0] * 4 + 3] >> 8;
    const points = ids.map(j => [buf.pos[j * 3], buf.pos[j * 3 + 2]] as Point);
    const box = bounds(points);
    // Dopravní značení a přechody dál používají přednost vrstev v RoadMeshes.
    const candidates = kind === KIND.zebra || kind === KIND.stopline || kind === KIND.arrow || (only && !only.has(kind)) || !intersects(cutBox, box) ? [] : cuts.filter(c => intersects(c.box, box));
    if (!candidates.length) { buf.idx.push(...ids); continue; }
    const vs = points.map((p, j): V => ({ p, weights: [+(j === 0), +(j === 1), +(j === 2)] }));
    let pieces = [vs];
    let changed = false;
    for (const cut of candidates) pieces = pieces.flatMap(poly => {
      if (!intersects(cut.box, bounds(poly.map(v => v.p)))) return [poly];
      const result = partition<V>(poly, cut.p, v => v.p, (a, b, t) => ({
        p: [a.p[0] + (b.p[0] - a.p[0]) * t, a.p[1] + (b.p[1] - a.p[1]) * t],
        weights: a.weights.map((w, j) => w + (b.weights[j] - w) * t) as V['weights'],
      }));
      if (result.inside.length) changed = true;
      return result.outside;
    });
    if (!changed) { buf.idx.push(...ids); continue; }
    if (i < base) buf.clipped = true;
    const ground = points.map(([x, z]) => height(x, z));
    for (const poly of pieces) {
      const vertices = poly.map(({ p: [x, z], weights }) => {
        const original = weights.findIndex(w => w > 1 - 1e-10);
        if (original >= 0) return ids[original];
        const lin = (v: number[], stride: number, k: number) => ids.reduce((s, j, m) => s + weights[m] * v[j * stride + k], 0);
        const lift = lin(buf.pos, 3, 1) - weights.reduce((s, w, m) => s + w * ground[m], 0);
        const color: RGB = [0, 1, 2].map(k => Math.round(lin(buf.col, 3, k))) as RGB;
        return buf.v(x, height(x, z) + lift, z, color, lin(buf.road, 4, 0), lin(buf.road, 4, 1),
          lin(buf.road, 4, 2), buf.road[ids[0] * 4 + 3], lin(buf.mask, 1, 0) / 255, buf.lane[ids[0]]);
      });
      for (let j = 1; j + 1 < vertices.length; j++) buf.idx.push(vertices[0], vertices[j], vertices[j + 1]);
    }
  }
  if (base === idx.length) buf.base = buf.idx.length;
}

/**
 * Z nakreslených pásů dlaždice odečte povrchy ulic na předmostí Palackého. Jen kresba: volat až po odvození herních
 * dat (`raisedFaces`, `footingMap`), kolize a nohy postav dál stojí na původním povrchu.
 */
export function clipDrawnUnderDeck(geo: (RoadGeo | null)[], rect: RoadTileInput['rect']): void {
  const cut = palackehoApronCut(), box = bounds(cut);
  if (box.x1 <= rect.minX || box.x0 >= rect.maxX || box.z1 <= rect.minZ || box.z0 >= rect.maxZ) return;
  type V = { p: Point; weights: [number, number, number] };
  for (const g of geo) {
    if (!g) continue;
    const index: number[] = [], extra = { position: [] as number[], color: [] as number[], road: [] as number[], mask: [] as number[], lane: [] as number[] };
    let count = g.position.length / 3, changed = false;
    for (let i = 0; i < g.index.length; i += 3) {
      const ids = [g.index[i], g.index[i + 1], g.index[i + 2]];
      const points = ids.map((j) => [g.position[j * 3], g.position[j * 3 + 2]] as Point);
      if (!UNDER_APRON.has(g.road[ids[0] * 4 + 3] >> 8) || !intersects(box, bounds(points))) { index.push(...ids); continue; }
      const result = partition<V>(points.map((p, j): V => ({ p, weights: [+(j === 0), +(j === 1), +(j === 2)] })), cut, (v) => v.p, (a, b, t) => ({
        p: [a.p[0] + (b.p[0] - a.p[0]) * t, a.p[1] + (b.p[1] - a.p[1]) * t],
        weights: a.weights.map((w, j) => w + (b.weights[j] - w) * t) as V['weights'],
      }));
      if (!result.inside.length) { index.push(...ids); continue; }
      changed = true;
      for (const poly of result.outside) {
        const vertices = poly.map(({ p: [x, z], weights }) => {
          const original = weights.findIndex((w) => w > 1 - 1e-10);
          if (original >= 0) return ids[original];
          const lin = (v: ArrayLike<number>, stride: number, k: number) => ids.reduce((sum, j, m) => sum + weights[m] * v[j * stride + k], 0);
          extra.position.push(x, lin(g.position, 3, 1), z);
          extra.color.push(...[0, 1, 2].map((k) => Math.round(lin(g.color, 3, k))));
          extra.road.push(lin(g.road, 4, 0), lin(g.road, 4, 1), lin(g.road, 4, 2), g.road[ids[0] * 4 + 3]);
          extra.mask.push(Math.round(lin(g.mask, 1, 0)));
          extra.lane.push(g.lane[ids[0]]);
          return count++;
        });
        for (let j = 1; j + 1 < vertices.length; j++) index.push(vertices[0], vertices[j], vertices[j + 1]);
      }
    }
    if (!changed) continue;
    const join = <T extends Float32Array | Uint8Array | Uint16Array>(a: T, b: number[]): T => {
      const out = new (a.constructor as new (n: number) => T)(a.length + b.length);
      out.set(a); out.set(b, a.length);
      return out;
    };
    g.position = join(g.position, extra.position); g.color = join(g.color, extra.color); g.road = join(g.road, extra.road);
    g.mask = join(g.mask, extra.mask); g.lane = join(g.lane, extra.lane); g.index = Uint32Array.from(index);
  }
}

function addPlatformPatches(bufs: Buf[], quad: (x: number, z: number) => number,
  height: RoadTileInput['height'], patches: PlatformPatch[]): void {
  const pending = patches.map(({ rec, profile, top, emit }) => {
    const { outline, bands, boarding, openBack } = profile;
    const cutters = (bands ? bandQuads(bands[0], bands.at(-1)!) : triangulate(outline))
      .map(p => ({ p, box: bounds(p) }));
    return { rec, outline, bands, boarding, cutters, top, openBack, emit };
  });
  const cuts = pending.flatMap(p => p.cutters);
  for (const b of bufs) clipRoadSurfaces(b, cuts, height);
  for (const { rec, outline, bands, boarding, cutters, top, openBack, emit: draw } of pending) {
    if (draw === false || !cutters.length) continue;
    const mosaic = mosaicPlatform(rec.id);
    const flat = rec.surface === 'asphalt';
    const code = roadCode(0, false, 0, false, rec.surface === 'sett', mosaic ? KIND.mosaic : flat ? KIND.curb : KIND.sidewalk);
    const color = flat ? C.asphaltMinor : C.sidewalk;
    const [ox, oz] = outline[0], dx = outline[1][0] - ox, dz = outline[1][1] - oz, l = Math.hypot(dx, dz) || 1;
    const bufFor = (ps: Point[]) => bufs[quad(ps.reduce((s, p) => s + p[0], 0) / ps.length, ps.reduce((s, p) => s + p[1], 0) / ps.length)];
    const vertex = (b: Buf, [x, z]: Point, lift: number, c: RGB, kind: number) =>
      b.v(x, height(x, z) + lift, z, c, ((z - oz) * dx - (x - ox) * dz) / l,
        ((x - ox) * dx + (z - oz) * dz) / l, 0, kind, 1);
    const topAt = (p: Point) => openBack && bands?.at(-1)?.includes(p) ? 0.035 : top;
    const emit = (ps: Point[], c: RGB, kind: number) => {
      const b = bufFor(ps);
      const ids = ps.map(p => vertex(b, p, topAt(p), c, kind));
      for (let i = 1; i + 1 < ids.length; i++) {
        const a = cross(ps[0], ps[i], ps[i + 1]);
        if (a < -1e-8) b.idx.push(ids[0], ids[i], ids[i + 1]);
        else if (a > 1e-8) b.idx.push(ids[0], ids[i + 1], ids[i]);
      }
    };
    if (bands) {
      for (let i = 1; i < bands.length; i++) {
        const border = i === 1, tactile = rec.tactile && i === 2;
        for (const ps of bandQuads(bands[i - 1], bands[i])) emit(ps,
          border ? MAIN_PLATFORM.stone : tactile ? MAIN_PLATFORM.tactile : color, border || tactile ? curbCode : code);
      }
    } else {
      const winding = Math.sign(outline.slice(1, -1).reduce((a, p, i) => a + cross(outline[0], p, outline[i + 2]), 0));
      for (const { p } of cutters) {
        let surface = [p];
        for (const i of boarding) {
          const edge = [outline[i], outline[(i + 1) % outline.length]];
          const band = bandQuads(edge, offsetEdge(edge, 0.36 * winding))[0];
          surface = surface.flatMap(poly => {
            const { inside, outside } = partition<Point>(poly, band, p => p, (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
            if (inside.length) emit(inside, MAIN_PLATFORM.tactile, curbCode);
            return outside;
          });
        }
        for (const poly of surface) emit(poly, color, code);
      }
    }
    // Obruba bez překryvu se svrškem. Materiál silnic je jednostranný, líc míří ven z obrysu.
    const winding = Math.sign(outline.slice(1, -1).reduce((a, p, i) => a + cross(outline[0], p, outline[i + 2]), 0));
    for (let i = 0; i < outline.length; i++) {
      let a = outline[i], q = outline[(i + 1) % outline.length];
      if (winding < 0) [a, q] = [q, a];
      const b = bufFor([a, q]);
      const ids = [vertex(b, a, MAIN_PLATFORM.bottom, C.curb, curbCode), vertex(b, q, MAIN_PLATFORM.bottom, C.curb, curbCode),
        vertex(b, q, topAt(q), C.curb, curbCode), vertex(b, a, topAt(a), C.curb, curbCode)];
      b.idx.push(ids[0], ids[3], ids[1], ids[1], ids[3], ids[2]);
    }
  }
}

export function buildRoadTile(inp: RoadTileInput): (RoadGeo | null)[] {
  if (inp.rect.minX === 0 && inp.rect.minZ === -1000 && inp.roads.some(r => r.id === 905486584)) {
    try { return stefanikQuads(inp); }
    catch (e) { console.warn('Štefánikův most – neověřené předmostí:', e); }
  }
  return buildRoadGround(inp);
}

// Stavba pásů i pro oddělené skupiny cest bez opětovného výběru mostu.
/** Zachová kresbu dlažby v krátké souvislé skupině obslužných pásů mezi dvěma dlážděnými cestami. */
export function pavedServiceLinks({ roads, way, rect }: Pick<RoadTileInput, 'roads' | 'way' | 'rect'>): Set<number> {
  const links = new Map<number, { length: number; nodes: Set<number>; complete: boolean }>();
  const byNode = new Map<number, number[]>();
  const paved = new Map<number, Set<number>>();
  for (const r of roads) {
    if (r.bridge || r.tunnel || r.p.length < 4) continue;
    const attr = way(r.id);
    const cls = attr?.cls ?? r.t;
    const surface = attr?.surf ?? 0;
    const candidate = (cls === 'service' || cls === 'service_minor') &&
      surface === 0 && !r.name && !r.tram && r.w <= 5 && !(attr && attr.flags & 7);
    const anchor = (surface === 1 || surface === 2) && (CARRIAGE.has(cls) || cls === 'pedestrian');
    if (!candidate && !anchor) continue;
    const link = links.get(r.id) ?? { length: 0, nodes: new Set<number>(), complete: true };
    for (let i = 0; i < r.p.length; i += 2) {
      const x = r.p[i], z = r.p[i + 1], node = coordKey(x, z);
      if (anchor) {
        const ids = paved.get(node) ?? new Set<number>();
        ids.add(r.id);
        paved.set(node, ids);
      } else {
        const ids = byNode.get(node) ?? [];
        ids.push(r.id);
        byNode.set(node, ids);
        link.nodes.add(node);
        link.complete &&= x > rect.minX + 1 && x < rect.maxX - 1 && z > rect.minZ + 1 && z < rect.maxZ - 1;
        if (i > 0) link.length += Math.hypot(x - r.p[i - 2], z - r.p[i - 1]);
      }
    }
    if (candidate) links.set(r.id, link);
  }
  const done = new Set<number>(), result = new Set<number>();
  for (const first of links.keys()) {
    if (done.has(first)) continue;
    const queue = [first], connections = new Set<number>(), anchors = new Set<number>();
    let meters = 0, complete = true;
    done.add(first);
    for (const id of queue) {
      const link = links.get(id)!;
      meters += link.length;
      complete &&= link.complete && link.length <= 100;
      for (const node of link.nodes) {
        if (paved.has(node) && !connections.has(node)) {
          connections.add(node);
          for (const other of paved.get(node)!) anchors.add(other);
        }
        for (const next of byNode.get(node) ?? []) if (!done.has(next)) {
          done.add(next);
          queue.push(next);
        }
      }
    }
    if (complete && meters <= 310 && anchors.size >= 2 && connections.size >= 2) for (const id of queue) result.add(id);
  }
  return result;
}

/** Dlažba souvislých ploch u Malovanky; vozovky s obrubníky a přechody leží na ní. Dílek kreslí dlaždice, ve které má střed. */
function platePaving(bufs: Buf[], quad: (x: number, z: number) => number, box: Bounds, height: (x: number, z: number) => number): void {
  const code = roadCode(0, false, 0, false, false, KIND.footway);
  for (const plate of MALOVANKA_PLATES) {
    const grid = plateGrid(plate, height);
    for (let i = 1; i < grid.length; i++) for (let k = 1; k < grid[i].length; k++) {
      // sever vlevo, sever vpravo, jih vlevo, jih vpravo; úhlopříčka stejná jako v plateFloor
      const c = [grid[i - 1][k - 1], grid[i - 1][k], grid[i][k - 1], grid[i][k]];
      const x = (c[0][0] + c[1][0] + c[2][0] + c[3][0]) / 4, z = (c[0][2] + c[2][2]) / 2;
      if (x < box.x0 || x >= box.x1 || z < box.z0 || z >= box.z1) continue;
      const b = bufs[quad(x, z)], [p, q, s, t] = c.map((v) => b.v(v[0], v[1], v[2], C.paving, v[0] - plate.rows[0][1], v[2], 50, code, 1));
      b.idx.push(p, t, q, p, s, t);
    }
  }
}

export function buildRoadGround(inp: RoadTileInput): (RoadGeo | null)[] {
  const pavedLinks = pavedServiceLinks(inp);
  const bufs = [new Buf(), new Buf(), new Buf(), new Buf()];
  const R = inp.rect;
  const half = (R.maxX - R.minX) / 2;
  const quad = (x: number, z: number) => (x - R.minX >= half ? 1 : 0) + (z - R.minZ >= half ? 2 : 0);
  const { cech } = inp;
  const upper = cech ? (x: number, z: number) => cech(x, z) ?? inp.height(x, z) : inp.height;
  const levelOf = (id: number) => inp.street?.(id) ?? inp.height;
  /** schody z náplavky: zem pod nimi končí u paty zdi, ulice nad nimi je výš, stupně k ní proto plynule vystoupají */
  const stairsUp = (r: RoadRec, flat: (x: number, z: number) => number): ((x: number, z: number) => number) => {
    const n = r.p.length, length = Math.max(4, Math.hypot(r.p[n - 2] - r.p[0], r.p[n - 1] - r.p[1])), ends: { x: number; z: number; rise: number }[] = [];
    for (const i of [0, n - 2]) {
      const x = r.p[i], z = r.p[i + 1];
      let top = -Infinity;
      for (const q of inp.roads) {
        const h = q.t === 'steps' || q.tunnel ? undefined : inp.street!(q.id);
        if (h) for (let k = 0; k < q.p.length; k += 2) if (Math.abs(q.p[k] - x) < 0.2 && Math.abs(q.p[k + 1] - z) < 0.2) top = Math.max(top, h(x, z));
      }
      if (top - flat(x, z) > 0.05) ends.push({ x, z, rise: top - flat(x, z) });
    }
    return ends.length ? (x, z) => flat(x, z) + Math.max(0, ...ends.map((e) => e.rise * (1 - Math.hypot(x - e.x, z - e.z) / length))) : flat;
  };
  /** výška, na které cesta leží: plocha u Malovanky, předpolí Čechova mostu, ulice na nábřeží, jinak zem */
  const heightOf = (r: RoadRec): ((x: number, z: number) => number) => {
    const approach = rampApproach(r.id);
    if (approach) return (x,z) => approach(x,z,inp.height(x,z));
    if (upperWays.has(r.id)) return (x,z) => upperHeight(z,inp.height(x,z));
    if (r.plate) return onPlate!;
    const flat = levelOf(r.id);
    if (r.t === 'steps' && inp.street) return stairsUp(r, flat);
    return cech && cechApproaches.has(r.id) ? (x, z) => cech(x, z) ?? flat(x, z) : flat;
  };
  const castleSteps: (readonly [number, number])[] = [];
  const stairs: (readonly [number, number])[] = [];
  const carriage = new CarriageIndex();
  const tileBox = { x0: R.minX, z0: R.minZ, x1: R.maxX, z1: R.maxZ };
  const nearby = { x0: R.minX - PLATFORM_PAD, z0: R.minZ - PLATFORM_PAD, x1: R.maxX + PLATFORM_PAD, z1: R.maxZ + PLATFORM_PAD };
  const axes = new TrackAxes(inp.edgeRails?.length ? [...inp.rails, ...inp.edgeRails.filter((r) => r.t !== 'rail')] : inp.rails);
  // Kryté ostrůvky v Průběžné ve výřezu nekrytých zastávek chybí.
  const platformsHere = inp.rails.filter(r => r.id === 985978094 || r.id === 985978095)
    .map(r => ({ id: r.id, p: Array.from(r.p), area: true, tactile: true }));
  const mapped = (rec: PlatformRec) => ({ rec, box: bounds(pointsOf(rec.p)) });
  const patches: PlatformPatch[] = (inp.platforms?.map(mapped) ??
    (platformsHere.length ? [...PLATFORM_DATA, ...platformsHere.map(mapped)] : PLATFORM_DATA))
    .filter(({ box }) => intersects(box, nearby))
    .flatMap(({ rec, box }) => {
      const ownerX = (box.x0 + box.x1) / 2, ownerZ = (box.z0 + box.z1) / 2;
      const owner = ownerX >= tileBox.x0 && ownerX < tileBox.x1 && ownerZ >= tileBox.z0 && ownerZ < tileBox.z1;
      const offset = EDGE_OFFSETS.get(rec.id);
      if (!owner && !offset) return [];
      const clear = axes.empty ? rec : { ...rec, p: clearOfTracks(rec.p, axes) };
      const profile = offset ? edgeProfile(pointsOf(clear.p), offset, rec.tactile)
        : boardingProfile(clear, inp.roads, inp.rails, r => CARRIAGE.has(r.t));
      return profile ? [{ profile, rec, top: WALK_TOP, emit: owner }] : [];
    });
  // mosty a tunely mají vlastní geometrii s kolmým koncem
  const own = new Set(inp.roads.filter((r) => (r.bridge && !r.plate) || r.tunnel).map((r) => r.id));
  const joins = own.size && inp.joins ? new Map([...inp.joins].filter(([, list]) => !list.some((w) => own.has(w.id)))) : inp.joins;
  const underpassWays = inp.roads.filter(r => lowerWays.has(r.id));
  // plocha navazuje na zem ve výšce, kterou má v kolizích i v mostech (Terrain.heightAt)
  const land = inp.grid && { ...inp.grid, waterLevelAsl: 0 }, plateGround = land ? (x: number, z: number) => sampleHeight(land, x, z) : inp.height;
  const onPlate = inp.roads.some((r) => r.plate) ? plateSurface(plateGround) : undefined;
  // plocha u Malovanky má vlastní výšku, její pásy se terénu nepřizpůsobují
  const ground = bufs, raised = onPlate ? [new Buf(), new Buf(), new Buf(), new Buf()] : bufs;
  if (onPlate) platePaving(raised, quad, tileBox, plateGround);
  const byId = new Map<number, RoadRec[]>();
  for (const r of inp.roads) if (!r.tunnel && CARRIAGE.has(inp.way(r.id)?.cls ?? r.t)) { const l = byId.get(r.id); if (l) l.push(r); else byId.set(r.id, [r]); }
  const driven = (id: number): readonly RoadRec[] => byId.get(id) ?? [];
  const crossingWays: RoadRec[] = [], footways: RoadRec[] = [], driveways: Lane[] = [], gaps: (() => void)[] = [];
  const under = sideEnds(inp, pavedLinks);
  /** kde přechod protíná osu silnice: přechody v uzlech i body cest `crossing` (mají s ulicí společný uzel) */
  const crossingPoints: { x: number; z: number }[] = axes.empty ? [] : [...inp.crossings, ...inp.roads.filter((r) => (inp.way(r.id)?.cls ?? r.t) === 'crossing' && !r.bridge && !r.tunnel).flatMap((r) => Array.from({ length: r.p.length >> 1 }, (_, i) => ({ x: r.p[i * 2], z: r.p[i * 2 + 1] })))];
  /**
   * Zastávky [x, z, směr], u kterých se nástupní ostrůvek dokreslí i vedle ulice bez chodníku: dokládá ho odečet ve stopIslands.ts,
   * nebo je nástupiště v OSM jako pěší cesta, ale zakrývá ho širší pás MHD (Jiráskovo nábřeží). Jinde může být nástup z chodníku
   * přes jízdní pruh a vymyšlený ostrůvek by byl chyba.
   */
  const islandStops: number[][] = [];
  for (let i = 0; i < (inp.platformStops?.length ?? 0); i += 3) {
    const [sx, sz, h] = inp.platformStops!.slice(i, i + 3), x = sx - 12 * Math.sin(h) - 4 * Math.cos(h), z = sz - 12 * Math.cos(h) + 4 * Math.sin(h);
    if (axes.distance(x, z) < 5 && (islandOnPhoto(sx, sz, h) || inp.roads.some((r) => r.t === 'busway' && !r.bridge && !r.tunnel && lineNear(r.p, x, z, r.w / 2)) &&
      inp.roads.some((r) => FOOTWAYS.has(inp.way(r.id)?.cls ?? r.t) && lineNear(r.p, x, z, 2.5)))) islandStops.push([sx, sz, h]);
  }
  /** leží kolej v tomhle bodě v asfaltu nebo v dlažbě (ne ve štěrku ani v trávě)? */
  const trackPaved = (x: number, z: number) => !inp.grassTrack?.(x, z) && !openTrack(x, z) && (carriage.at(x, z) !== TRACK.ballast || !!inp.paved?.(x, z));
  /** bod uvnitř vozovky jiné silnice než `own` (pás MHD se nepočítá, v něm ostrůvek leží) */
  const inOtherLane = (own: RoadRec) => (x: number, z: number) => inp.roads.some((r) => {
    if (r.id === own.id || r.bridge || r.tunnel || r.p.length < 4) return false;
    const cls = inp.way(r.id)?.cls ?? r.t;
    if (cls === 'crossing' || FOOTWAYS.has(cls) || !overStrip(r.p, x, z, r.w / 2 - 0.3)) return false;
    // pás MHD nebo obslužná cesta po kolejích ostrůvek nese, příčná ulice ne
    return (r.t !== 'busway' && r.t !== 'service') || !alongTrack(r.p, x, z);
  });
  /** vede čára u bodu souběžně s nejbližší kolejí? */
  const alongTrack = (p: ArrayLike<number>, x: number, z: number): boolean => {
    let best = Infinity, dx = 0, dz = 0, px = 0, pz = 0;
    for (let k = 0; k + 3 < p.length; k += 2) {
      const ex = p[k + 2] - p[k], ez = p[k + 3] - p[k + 1], t = Math.max(0, Math.min(1, ((x - p[k]) * ex + (z - p[k + 1]) * ez) / (ex * ex + ez * ez || 1))), qx = p[k] + ex * t, qz = p[k + 1] + ez * t, d = Math.hypot(x - qx, z - qz);
      if (d < best) { best = d; const l = Math.hypot(ex, ez) || 1; dx = ex / l; dz = ez / l; px = qx; pz = qz; }
    }
    const a = axes.distance(px + dx * 3, pz + dz * 3), b = axes.distance(px - dx * 3, pz - dz * 3);
    return a < 4 && b < 4 && Math.abs(a - b) < 2;
  };
  for (const r of inp.roads) {
    const bufs = r.plate ? raised : ground;
    if ((r.bridge && !r.plate) || r.tunnel || r.p.length < 4) continue;
    if (r.id === RASIN_PROMENADE_ACCESS) continue;
    const raisedWay = r.plate ? undefined : inp.street?.(r.id), H = heightOf(r);
    const a = inp.way(r.id);
    const cls = a?.cls ?? r.t;
    // pěší část plochy vydláždí `platePaving` až k zábradlí, samostatné pásy by přes okraj visely nad zářezem
    if (r.plate && !CARRIAGE.has(cls) && cls !== 'crossing') continue;
    const w = r.w;
    const hw = w / 2;
    // pěší zóna s kolejemi (OSM `embedded_rails=tram`, např. smyčka Výstaviště): trať v dlažbě ulice
    if (r.tram && !CARRIAGE.has(cls)) carriage.add(r.p, Math.max(hw, 1.6), a ? a.surf === 1 : true);
    if (CARRIAGE.has(cls)) {
      const lanes = a?.lanes ?? 2;
      const oneway = !!(a && a.flags & 1);
      const base = cls.replace('_link', '');
      const center: 0 | 1 | 2 | 3 = oneway ? 0 : base === 'primary' || base === 'trunk' ? (lanes >= 4 ? 3 : 2) : base === 'secondary' || base === 'tertiary' ? 1 : 0;
      const courtyardPaving = pavedLinks.has(r.id);
      const sett = courtyardPaving || a?.surf === 1;
      carriage.add(r.p, hw, sett);
      driveways.push({ p: r.p, hw });
      // plocha křižovatky: kruh o poloměru nejširší vozovky v uzlu (oblouky trati přes křižovatku leží v dlažbě)
      for (let k = 0; k + 1 < r.p.length; k += 2) {
        const list = inp.junctions.get(coordKey(r.p[k], r.p[k + 1]));
        if (list) carriage.add([r.p[k], r.p[k + 1], r.p[k], r.p[k + 1]], Math.max(...list.map((j) => j.w)), sett);
      }
      const color = courtyardPaving ? C.settWalk : sett ? C.sett : a?.surf === 3 ? C.concrete : a?.surf === 4 ? C.unpaved : rankOf(cls) >= 4 ? C.asphaltMajor : rankOf(cls) >= 2 ? C.asphalt : C.asphaltMinor;
      const lift = carriageLift(cls) + (sett ? SETT_ABOVE : 0);
      const mIv = junctionIntervals(r.p, r.id, inp.junctions, 1.5);
      const sIv = junctionIntervals(r.p, r.id, inp.junctions, 0.8);
      const breaks = [...mIv.flatMap(([x, y]) => [x, x + 0.5, y - 0.5, y]), ...sIv.flat(), ...endBreaks(r.p, under.get(r))];
      // Maska značení v Ultra řídí také schod u volného okraje vozovky.
      const markMask = (s: number) => (r.id === KLAROV_DRIVE || inIntervals(s, mIv) ? 0 : 1);
      // Na hraně dlaždic leží vedle výhybky dlouhý úsek nábřeží s příčným sklonem.
      const quay = r.id === 135704733;
      const upperStrip = upperWays.has(r.id);
      if (upperStrip) {
        // Zahuštění jen kolem podjezdu, navazující úsek 11096206 pokračuje dalších 380 m.
        let station = 0;
        for (let k = 2; k < r.p.length; k += 2) {
          const len = Math.hypot(r.p[k] - r.p[k-2], r.p[k+1] - r.p[k-1]);
          for (let s = 2; s < len; s += 2) {
            const z = r.p[k-1] + (r.p[k+1] - r.p[k-1]) * s / len;
            if (z > 4986 && z < 5074) breaks.push(station + s);
          }
          station += len;
        }
      }
      const lowerStrip = lowerWays.has(r.id);
      const miters = endJoins(r.p, r.id, joins);
      if (lowerStrip) {
        // Poloha pod deskou mění layer, ale spodní vozovka v uzlu pokračuje v téže výšce.
        for (const [end, i] of [0, r.p.length - 2].entries()) {
          for (const next of underpassWays) {
            if (next === r) continue;
            const j = [0, next.p.length - 2].find(j => next.p[j] === r.p[i] && next.p[j + 1] === r.p[i + 1]);
            if (j === undefined) continue;
            const k = j === 0 ? 2 : j - 2;
            miters[end] = { id: next.id, dx: next.p[k] - next.p[j], dz: next.p[k + 1] - next.p[j + 1] };
            break;
          }
        }
      }
      const smp = samplePolyline(r.p, breaks, H, r.plate || quay || rampApproach(r.id) || lowerStrip ? 1.6 : 12, 0.025, miters);
      if (lowerStrip) {
        const tail = smp[smp.length - 1];
        tail.x = r.p[r.p.length - 2];
        tail.z = r.p[r.p.length - 1];
      }
      joinPortal(r.id, smp);
      // Dlážděné zakončení Templové od čela vozovky k průchodu V Templu.
      // Pod užšími pěšími pásy necháme centimetr odstupu, aby povrchy neblikaly.
      if (r.id === 215492982) {
        const end = smp[smp.length - 1], paving = samplePolyline([end.x, end.z, 325.9, 0.3], [], H);
        const rise = FOOTWAY_LIFT - 0.01;
        strip(bufs, quad, paving, [{ u: -3.2, lift: rise }, { u: 3.2, lift: rise }], C.settWalk, 3.2,
          roadCode(0, false, 0, false, true, KIND.footway), H);
      }
      const frontage = VELETRZNI_FRONTAGE.has(r.id);
      // Auta stojí částečně vně typového hw; zábrana ani nový obrubník jim nesmí procházet bokem.
      const shoulder = frontage && r.pkR ? 1.3 : 0;
      const divisions = quay ? 10 : r.plate ? 4 : w >= 9 ? 2 : 1;
      const cols = Array.from({ length: divisions + 1 }, (_, i) => ({ u: hw * (2 * i / divisions - 1), lift }));
      if (shoulder) cols.push({ u: hw + shoulder, lift });
      if (frontage) {
        const edge = smp.map(a => [a.x + a.rx * (hw + shoulder) * a.m, a.z + a.rz * (hw + shoulder) * a.m] as Point);
        const width = Math.max(4, ...inp.roads.flatMap(p => p.t === 'footway' && !p.bridge && !p.tunnel
          ? parallelOffsets(edge[0], edge.at(-1)!, p.p).filter(d => d > 0 && d < 6).map(d => d + p.w / 2) : []));
        if (edge.length >= 2) patches.push({ rec: { id: r.id, p: [], area: false, tactile: false, surface: 'sett' },
          profile: edgeProfile(edge, width, false, true), top: lift + SIDEWALK_LIFT });
      }
      const kind = (a?.surf ?? 0) >= 2 ? KIND.nonAsphalt : KIND.carriage;
      // Posun po celých periodách přerušované čáry: jiná poloha oprav v každé ulici, značení beze změny.
      const phase = kind === KIND.carriage && !sett ? (r.id & 127) * 9 : 0;
      const asphaltCode = roadCode(lanes, oneway, center, base === 'motorway' || base === 'trunk', sett, kind) + (rankOf(cls) * 2 + (sett ? 1 : 0)) / LAYER_STEPS;
      const paint = laneBits(a?.paint, r.pkL, r.pkR);
      const start = quay ? bufs.map(b => b.mask.length) : null;
      const ends = under.get(r);
      if (!ends) strip(bufs, quad, smp, cols, color, hw, asphaltCode, H, markMask, undefined, phase, paint, quay);
      else {
        // ústí do ulice s jiným povrchem: uvnitř ní leží tahle vozovka pod ní, takže končí na jejím okraji
        const len = smp[smp.length - 1].s, part = (s0: number, s1: number) => { const m = (s0 + s1) / 2; return ends.start && m < ends.start.d ? ends.start : ends.end && m > len - ends.end.d ? ends.end : undefined; };
        strip(bufs, quad, smp, cols, color, hw, asphaltCode, H, markMask, (s0, s1) => !!part(s0, s1), phase, paint, quay);
        for (const e of [ends.start, ends.end]) if (e) {
          const code = Math.floor(asphaltCode) + (e.rank * 2 - 1) / LAYER_STEPS;
          strip(bufs, quad, smp, cols.map((c) => ({ ...c, lift: c.lift - lift + e.lift })), color, hw, code, H, markMask, (s0, s1) => part(s0, s1) !== e, phase, paint, quay);
        }
      }
      // Levý okraj vozovky prosvítá mezi větvemi výhybky. Patří tam
      // asfalt trati bez řezané opravy a bez stínu fiktivního obrubníku.
      if (start) for (const [q, b] of bufs.entries()) for (let i = start[q]; i < b.mask.length; i++) {
        const x = b.pos[3*i], z = b.pos[3*i+2];
        if (x < 460 || b.road[4*i] > -2 || axes.distance(x, z) > 2.5) continue;
        b.mask[i] = 0;
        for (let k = 0; k < 3; k++) b.col[3*i+k] = C.tram[k];
      }
      if (upperStrip) {
        // Pod mostovkou uzavřít jen bok desky, mimo průjezd líc náspu až na zem.
        const foot = (x:number,z:number) => {
          const ground = inp.height(x,z);
          if (z < 5008 || z > 5040 || lowerProfile(x,z).distance > 6) return ground;
          return H(x,z) - slabDepth + WALL_FOOT;
        };
        sideWalls(bufs, quad, smp, hw, lift, H, foot, false, undefined, true);
        // Podhled má opačné pořadí vrcholů než asfalt.
        for (let i = 1; i < smp.length; i++) {
          const a = smp[i-1], b = smp[i];
          if (Math.min(a.z, b.z) > 5040 || Math.max(a.z, b.z) < 5008) continue;
          const buf = bufs[quad(a.x, a.z)];
          const v = (s: Sample, u: number) => {
            const x = s.x + s.rx * u * s.m, z = s.z + s.rz * u * s.m;
            return buf.v(x, H(x,z) - slabDepth, z, CONCRETE_WALL_COLOR, PLAIN_FACE, s.s, hw, CONCRETE_WALL, 1);
          };
          const p = v(a,-hw), q = v(a,hw), r = v(b,-hw), t = v(b,hw);
          buf.idx.push(p,r,q,q,r,t);
        }
      } else if (rampApproach(r.id)) {
        sideWalls(bufs, quad, smp, hw, lift, H, inp.height, false, r, false, inp.banks);
        // Opěra na straně mostu zavře prostor mezi bočními zdmi pod deskou.
        const end = r.id === 4087940 ? 1 : -1;
        const a = smp[end === 1 ? smp.length - 1 : 0], buf = bufs[quad(a.x, a.z)];
        const [u,v] = [-end,end].map(side => {
          const x = a.x + side*a.rx*hw*a.m, z = a.z + side*a.rz*hw*a.m;
          const vertex = (y: number) => buf.v(x, y, z, C.wall, PLAIN_FACE, a.s, hw, STONE_WALL, 1);
          const base = inp.height(x,z) - WALL_FOOT, top = H(x,z) + lift;
          return { x, z, base, top, hi: vertex(top), lo: vertex(base) };
        });
        buf.idx.push(u.hi, v.hi, u.lo, u.lo, v.hi, v.lo);
        inp.banks?.push(u.x, u.z, v.x, v.z, Math.min(u.base, v.base), u.top, v.top);
      } else if (raisedWay) {
        // Bok severní vozovky vede pod výhybkou. Dlouhá tětiva by vystoupila
        // nad trať, zatímco protější chodník má zachovat původní profil.
        const wall = r.id === 1118724581 ? samplePolyline(r.p, breaks, H, 1.6, 0.025, endJoins(r.p, r.id, joins)) : smp;
        // Krátká ramena na desce Štefánikova mostu končí nad podjezdem.
        // Jejich boky by visely z mostovky do spodní ulice. Uzavírá ji
        // průběžný bok nábřeží, u 904256663 pod hranou asfaltu bez přesahu chodníku.
        const onDeck = r.id === 22897803 || r.id === 905486594 || r.id === 905525706 || r.id === 954423496;
        const width = hw + ((a?.flags ?? 0) & 6 ? SIDEWALK_W[base] ?? SIDEWALK_MIN_W : 0);
        // Jižní bok západního pásu má přesah pro odhadnutý chodník. Korunu schováme pod skutečnou pěší dlažbu.
        const stefanikWalk = r.id === STEFANIK_WEST_ROAD ? inp.street?.(STEFANIK_WALK.id) : undefined;
        const wallHeight = stefanikWalk ? (x: number, z: number) => z > -860
          ? Math.min(H(x, z), stefanikWalk(x, z) + FOOTWAY_LIFT - lift - 0.06) : H(x, z) : H;
        if (!onDeck) sideWalls(bufs, quad, wall, width, lift - 0.02, wallHeight, inp.height, false, r);
      }
      if (r.id === KOMUNARDU_CURB_WAY && kind === KIND.carriage && !sett) for (const face of curbJoinOverlay(smp, hw)) {
        const b = bufs[quad(face[0].x, face[0].z)];
        const [p, q, s, t] = face.map(v => b.v(v.x, H(v.x, v.z) + lift + v.rise, v.z, color, v.u, v.s + phase, hw, asphaltCode, markMask(v.s), paint));
        b.idx.push(p, q, t, q, s, t);
      }
      // chodníky s obrubníkem (vynechané v křižovatkách)
      const fl = a?.flags ?? 0;
      const gapStops = base === 'motorway' || base === 'trunk' || (fl & 6) === 6 || axes.empty ? [] : islandStops.filter(([x, z]) => lineNear(r.p, x, z, hw + 40));
      if ((fl & 6 || gapStops.length) && base !== 'motorway' && base !== 'trunk') {
        const sw = SIDEWALK_W[base] ?? SIDEWALK_MIN_W;
        const top = lift + SIDEWALK_LIFT;
        const skip = (s0: number, s1: number) => inIntervals((s0 + s1) / 2, sIv);
        const code = roadCode(0, false, 0, false, false, mosaicWalk(r.name) ? KIND.mosaic : KIND.sidewalk), curb = roadCode(0, false, 0, false, false, KIND.curb);
        const single = !!(fl & WAY.ONEWAY);
        /** null = celou stranu nakreslil `trimmedWalk`, jinak rohy, které souvislý pás vynechá; `islandOnly` = jen ostrůvek zastávky */
        const side = (sg: 1 | -1, islandOnly = false): WalkCorner[] | null => {
          const corners = islandOnly ? [] : walkCorners(r, sg, hw, hw + sw, inp.junctions, driven, sIv);
          const trim = (only: boolean) => trimmedWalk({ corners, only, bufs, quad, H, axes, stops: inp.tramStops ?? [], islandAt: islandOnly ? gapStops : undefined, dips: axes.empty ? undefined : stationsOn(r.p, crossingPoints), taken: islandOnly && gapStops.length ? inOtherLane(r) : undefined,
            line: r.p, sg, hw, sw: islandOnly ? ISLAND_MAX : sw, lift, top, code, skip: islandOnly ? () => false : skip, breaks: corners.length ? [...breaks, ...corners.flatMap((c) => c.breaks)] : breaks, joins: endJoins(r.p, r.id, joins), oneway: single,
            lane: laneOffset(w, a?.lanes ?? 1, single, single && sg < 0 ? 99 : 0) });
          if (!axes.empty && trim(false)) return null;
          if (corners.length) trim(true);
          return corners;
        };
        for (const sg of [1, -1] as const) {
          // kde ulice chodník nemá (Jiráskovo nábřeží: chodník patří pásu MHD), kreslí se jen ostrůvek zastávky
          if (!(fl & (sg > 0 ? 4 : 2))) { side(sg, true); continue; }
          const corners = side(sg);
          if (!corners) continue;
          const line = corners.length ? samplePolyline(r.p, [...breaks, ...corners.flatMap((c) => c.breaks)], H, r.plate ? 1.6 : 12, 0.025, endJoins(r.p, r.id, joins)) : smp;
          const omit = corners.length ? (s0: number, s1: number) => skip(s0, s1) || corners.some((c) => (s0 + s1) / 2 > c.from && (s0 + s1) / 2 < c.to) : skip;
          const kerb = [{ u: sg * hw, lift }, { u: sg * hw, lift: top }], walk = [{ u: sg * hw, lift: top }, { u: sg * (hw + sw), lift: top }];
          if (sg < 0) { kerb.reverse(); walk.reverse(); }
          strip(bufs, quad, line, kerb, C.curb, hw, curb, H, undefined, omit);
          strip(bufs, quad, line, walk, C.sidewalk, hw + sw, code, H, undefined, omit);
        }
      }
      // vozovka bez chodníku vedle koleje: v úzké mezeře pokračuje povrch vozovky (jinak v ní byl vidět hrot malované dlažby)
      if (!axes.empty && base !== 'motorway' && base !== 'trunk' && (fl & 6) !== 6) {
        const at = (q: Sample, u: number, sg: number): Point => [q.x + q.rx * u * q.m * sg, q.z + q.rz * u * q.m * sg];
        gaps.push(() => fillAlong(r.p, H, [], (x, z, dx, dz) => [1, -1].some((sg) => axes.distance(x - dz * sg * hw, z + dx * sg * hw) < GAP_FILL + TRACK_EDGE + 0.1), (q, sg) => {
          if (fl & (sg > 0 ? 4 : 2)) return null;
          const g = gapTo((u) => axes.distance(...at(q, u, sg)), hw, GAP_FILL);
          if (!(g > 0 && g < Infinity)) return null;
          const n = axes.nearest(...at(q, hw + g, sg));
          return !n || !trackPaved(n.x, n.z) ? null : g;
        }, (a, b, ga, gb, sg) => {
          const [x, z] = at(a, hw + ga / 2, sg);
          if (drawnLane(x, z)) return;
          const buf = bufs[quad(x, z)], kd = roadCode(1, true, 0, false, sett, KIND.carriage) + (asphaltCode % 1);
          const v = (q: Sample, u: number) => { const [px, pz] = at(q, u, sg); return buf.v(px, H(px, pz) + lift, pz, color, u * sg, q.s, FILL_HW, kd, 0); };
          const a0 = v(a, hw), a1 = v(a, hw + ga + 0.05), b0 = v(b, hw), b1 = v(b, hw + gb + 0.05);
          if (sg > 0) buf.idx.push(a0, a1, b0, a1, b1, b0); else buf.idx.push(a0, b0, a1, a1, b0, b1);
        }));
      }
      continue;
    }
    if (cls === 'steps' && r.id === CASTLE_STAIR_WAY) {
      const part = castlePath.tileSpan(r.p);
      if (part) { castleSteps.push(part); continue; }
    }
    if (cls === 'steps' && r.id === NUSLE_STAIR_WAY) {
      const part = nusleTileSpan(r.p);
      if (part) { stairs.push(part); continue; }
    }
    // přechody až po všech vozovkách: zebra končí u obrubníku
    if (cls === 'crossing') { if (r.id !== KAMPA_CROSSING) crossingWays.push(r); continue; }
    // pěší a cyklistické cesty také, vozovkou by prosvítaly
    footways.push(r);
  }
  /** leží bod v nakreslené vozovce? `carriage` počítá i kruh kolem uzlu křižovatky, kde vozovka být nemusí */
  const drawnLane = (x: number, z: number) => !!carriage.at(x, z, -0.3) && driveways.some(({ p, hw }) => lineNear(p, x, z, hw - 0.3));
  // až je známá plocha všech vozovek dlaždice
  for (const draw of gaps) draw();
  for (const r of footways) {
    const raisedWay = inp.street?.(r.id), H = heightOf(r), a = inp.way(r.id), cls = a?.cls ?? r.t, hw = r.w / 2;
    // pěší a cyklistické cesty (úzké pásy: zjednodušený tvar, řidší vzorky)
    const line = simplifyLine(r.p, 0.35);
    // pěší zóny a chodníky z kostek (OSM surface=sett: Na Kampě, Malá Strana, Staré Město) šedé jako žula
    const settWalk = a?.surf === 1 && cls !== 'steps' && cls !== 'cycleway';
    const color = settWalk ? C.settWalk : cls === 'pedestrian' ? C.pedestrian : cls === 'cycleway' ? C.cycleway : cls === 'steps' ? C.steps : (a?.surf ?? (cls === 'path' || cls === 'track' ? 4 : 2)) === 4 ? C.path : C.paving;
    const kind = cls === 'pedestrian' ? KIND.pedestrian : cls === 'footway' && mosaicWalk(r.name) ? KIND.mosaic : KIND.footway;
    const lift = cls === 'pedestrian' ? PEDESTRIAN_LIFT : FOOTWAY_LIFT;
    // široká pěší zóna leží i vedle vozovky, která jí prochází
    const code = roadCode(0, false, 0, false, settWalk, kind) | (r.green ? GREEN_PATH : 0) | (r.square ? SQUARE_PATH : 0);
    for (const p of (cls === 'pedestrian' ? pedestrianEnds(line, driveways, hw) : offRoads(line, driveways)).flatMap((p) => outsideLowerRoad(r.id, p))) {
      if (cls === 'pedestrian' && p !== line && !coversLowerRoad(r.id)) for (const end of [false, true]) {
        const i = end ? line.length - 2 : 0, j = end ? p.length - 2 : 0;
        const x = line[i], z = line[i + 1], dx = p[j] - x, dz = p[j + 1] - z;
        const len = Math.hypot(dx, dz), b = bufs[quad(x, z)];
        for (const poly of apron(bufs, x, z, p[j], p[j + 1], hw)) {
          const ids = poly.map(([a, c]) => b.v(a, H(a, c) + lift, c, color,
            ((c - z) * dx - (a - x) * dz) / len, ((a - x) * dx + (c - z) * dz) / len, hw, code, 1));
          for (let k = 2; k < ids.length; k++) b.idx.push(ids[0], ids[k - 1], ids[k]);
        }
      }
      // Na jižním ústí podchodu na Klárově mají oba pásy stejnou šířku,
      // ale různý směr. Společný řez odstraní klín odkrytého podkladu.
      const ends: (WayJoin | undefined)[] = [];
      const south = r.id === 1150751902;
      if (south || r.id === 28701759) {
        const next = footways.find(w => w.id === (south ? 28701759 : 1150751902));
        if (next) {
          const other = simplifyLine(next.p, 0.35);
          const i = south ? p.length - 2 : 0, j = south ? 0 : other.length - 2;
          const k = j + (south ? 2 : -2);
          if (p[i] === other[j] && p[i + 1] === other[j + 1]) {
            ends[south ? 1 : 0] = { id: next.id, dx: other[k] - p[i], dz: other[k + 1] - p[i + 1] };
          }
        }
      }
      const smp = samplePolyline(p, [], H, 20, 0.05, ends);
      // Vzorkování zaokrouhluje délku na centimetry, uzel musí být přesný.
      if (ends[1]) {
        const last = smp[smp.length - 1];
        last.x = p[p.length - 2]; last.z = p[p.length - 1];
      }
      strip(bufs, quad, smp, [{ u: -hw, lift }, { u: hw, lift }], color, hw, code, H);
      if (raisedWay || (cls === 'steps' && H !== inp.height)) sideWalls(bufs, quad, smp, hw, lift - 0.02, H, inp.height, digPath(r.id));
    }
    // chodník podél ulice, kterou data kreslí přes jeho osu: zůstane část od kraje vozovky ven
    if (cls !== 'pedestrian') for (const { side, cuts } of besideRoads(line, driveways, hw)) for (let i = 1; i < cuts.length; i++) {
      const a = cuts[i - 1], c = cuts[i], b = bufs[quad((a.ax + c.ax) / 2, (a.az + c.az) / 2)];
      const v = (x: number, z: number, u: number, s: number) => b.v(x, H(x, z) + lift, z, color, u * side, s, hw, code, 1);
      const p = v(a.ax, a.az, a.u, a.s), q = v(a.bx, a.bz, hw, a.s), r1 = v(c.bx, c.bz, hw, c.s), t = v(c.ax, c.az, c.u, c.s);
      if (side > 0) b.idx.push(p, q, t, q, r1, t); else b.idx.push(p, t, q, t, r1, q);
    }
  }
  const closing = inp.street && inp.closing !== null ? { ...inp, ...inp.closing } : null;
  if (closing) { const banked = bankWalls(bufs, quad, closing); inp.aprons?.push(...banked.filter((q) => q.walk)); fillStreet(bufs, quad, closing, banked); skirtWalls(bufs, quad, closing); patchGaps(bufs, quad, closing); }
  // Pás trati a značení berou výšku z hotové vozovky, ne jen z terénu: každý pás vzorkuje terén jinde, na hraně nábřeží
  // se tak vozovka zvedla nad pás až o decimetry a asfalt zakryl kolejnice.
  const isTram = (r: RailRec) => r.t === 'tram' && !r.bridge && !r.tunnel && r.p.length >= 4;
  const trams = inp.rails.filter(isTram).map((r) => r.p);
  for (const b of bufs) { if (inp.grid) conformToTerrain(b, inp.grid); if (inp.grid?.cut) dropCliffs(b, inp.grid.cut); b.base = b.idx.length; }
  if (closing) {
    // Dlažba před Štefánikovým mostem se druhým přizpůsobením neposouvá, podlaha zářezů pod ní ano.
    stefanikVerge(bufs, quad, closing);
    for (const b of bufs) b.base = b.idx.length;
    floorUnder(bufs, quad, closing);
  }
  // Úzkou podlahu u Vyšehradu by druhé přizpůsobení vytáhlo zpět na svah nad ulicí.
  if (closing && tunnelQuay(closing.rect)) {
    portalPaving(bufs,quad,closing);
    for (const b of bufs) b.base=b.idx.length;
  }
  const top = new PavingTop(bufs, [...trams, ...crossingWays.map((r) => inp.crossingWays?.get(r.id)?.whole?.p ?? r.p)], [inp.crossings, inp.stops, inp.arrows ?? []]);
  const paved = (base: (x: number, z: number) => number) => (x: number, z: number) => {
    const ground = base(x, z);
    let y = top.at(x, z) - PAVING_LIFT;
    // zvednutá vozovka se láme i mezi vzorky: platí její nejvyšší místo v okolí, jinak hřeben prorazí pás
    if (y > ground + 0.08) for (let k = 0; k < 8; k++) y = Math.max(y, top.at(x + RIDGE[k][0], z + RIDGE[k][1]) - PAVING_LIFT);
    return Math.max(ground, y);
  };
  const H = paved(upper), onGround = H;
  const walks = crossingWays.some((r) => !inp.crossingWays?.has(r.id)) ? inp.roads.filter((r) => !CARRIAGE.has(inp.way(r.id)?.cls ?? r.t)) : [];
  const drawn = new Set<number>();
  /** staničení po 1,5 m v místech, kde přechod vede přes koleje: hustší síť leží nad jejich pásem i ve svahu (liftZebras) */
  const onTracks = (p: ArrayLike<number>): number[] => {
    const out: number[] = [];
    if (axes.empty) return out;
    for (let k = 0, s = 0; k + 3 < p.length; k += 2) {
      const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], len = Math.hypot(dx, dz), n = Math.ceil(len / 1.5) || 1;
      for (let t = 0; t <= n; t++) if (axes.distance(p[k] + dx * t / n, p[k + 1] + dz * t / n) < 2.2) out.push(s + len * t / n);
      s += len;
    }
    return out;
  };
  for (const r of crossingWays) {
    // na ploše u Malovanky leží přechod na ní, ne na terénu pod ní
    const bufs = r.plate ? raised : ground;
    const base = heightOf(r), h = r.plate || base === inp.height ? base : base === upper ? H : paved(base), n = r.p.length, known = inp.crossingWays?.get(r.id), whole = known?.whole;
    if (whole && drawn.has(r.id)) continue; // další kus téže cesty v dlaždici
    drawn.add(r.id);
    const others = walks.filter((o) => o !== r).map((o) => o.p);
    // přechod bez značení ve vozovce není vidět, zůstanou z něj jen konce mimo ni
    const plain = !!((inp.way(r.id)?.flags ?? 0) & WAY.UNMARKED);
    const trim: [boolean, boolean] = plain ? [true, true] : known?.trim ?? [endsOnWalk(r.p[0], r.p[1], others), endsOnWalk(r.p[n - 2], r.p[n - 1], others)];
    const { zebra, walk } = crossingSpan(whole?.p ?? r.p, whole ? [...driveways, ...whole.roads] : driveways, trim);
    const draw = (line: number[], lift: number, color: RGB, kind: number) => {
      for (const { p, s } of whole ? clipLine(line, R) : [{ p: line, s: 0 }]) { // pruhy zebry pokračují přes hranici dlaždice
        const fine = kind === KIND.zebra ? onTracks(p) : [];
        strip(bufs, quad, samplePolyline(p, fine, h, r.plate ? 1.6 : 20, r.plate ? 0.025 : 0.05), (fine.length || r.plate ? [-1.6, 0, 1.6] : [-1.6, 1.6]).map((u) => ({ u, lift })), color, 1.6, roadCode(0, false, 0, false, false, kind), h, undefined, undefined, s);
      }
    };
    if (!plain) draw(zebra, CROSSING_LIFT, C.asphalt, KIND.zebra);
    for (const p of walk) draw(p, FOOTWAY_LIFT, C.paving, KIND.footway);
  }
  // tramvajové pásy s kolejnicemi (shader RoadMeshes; Transit kreslí kolejnice z GTFS jen tam, kde pás chybí: mosty)
  const around = inp.edgeRails?.length ? [...trams, ...inp.edgeRails.filter(isTram).map((r) => r.p)] : trams;
  for (const r of inp.rails) {
    if (r.t !== 'tram' || r.bridge || r.tunnel || r.p.length < 4) continue;
    const line = trackLine(r), flat = inp.street?.(r.id);
    const under = flat ? cech ? (x: number, z: number) => cech(x, z) ?? flat(x, z) : flat : upper, H = flat ? paved(under) : onGround;
    // ve vozovce (asfalt nebo kostky podle ulice), jinde samostatné těleso se štěrkem a pražci (OSM povrch trati
    // má jen asi 8 % úseků, proto podle polohy vůči vozovkám dlaždice)
    // Výhybka východně od Štefánikova mostu je zapuštěná do asfaltu i mezi
    // jízdními pásy. Ve svahu potřebuje kratší díly, aby se hlava nezanořila do krytu.
    const junction = R.minZ === -1000 && (R.minX === 0 || R.minX === 500) &&
      (r.id === 22897820 || r.id === 30079447 || r.id === 416050996 || r.id === 1019203425 || r.id === 1019203426);
    const beside = pairCandidates(r.p, around);
    const cover = (x: number, z: number) => { const st = carriage.at(x, z); return st === TRACK.ballast && inp.paved?.(x, z) ? TRACK.sett : st; };
    const tr = trackStates(line, (x, z, dx, dz) => {
      if (inp.grassTrack?.(x, z)) return TRACK.grass;
      if (junction && x >= 460 && x <= 510) return TRACK.road;
      if (openTrack(x, z)) return TRACK.ballast;
      const st = cover(x, z);
      if (st !== TRACK.ballast || !beside.length) return st;
      // dvojice kolejí má společný povrch: stačí, když ve vozovce leží jedna z nich
      for (const side of [1, -1] as const) { const q = besideTrack(beside, x, z, dx, dz, side), other = q && cover(q.x, q.z); if (other) return other; }
      return st;
    });
    const wideBed = railsBeside(r.p, around);
    const bends = [...tr.breaks, ...raisedBends(line, under, H)];
    const smp = samplePolyline(line, wideBed ? [...bends, ...wideBed.breaks] : bends, H, junction ? 1 : 16, 0.04, [], 1.25);
    for (let st: number = TRACK.ballast; st <= (inp.grassTrack ? TRACK.grass : TRACK.sett); st++) {
      const hw = trackHalf(st), color = trackColor(st);
      // nad vozovkou všech tříd (nejvýš 0,068 m); dřív ležel pod asfaltem a vykukoval z něj v trojúhelníkových skvrnách
      const sides = wideBed && hw === BED ? wideBed.kinds : [0];
      // Krátká spojka přes hranu dlaždice má zlom příčného sklonu přímo pod osou.
      const middle = junction && r.id === 1019203425 ? [{ u: 0, lift: TRAM_LIFT }] : [];
      for (const w of sides) strip(bufs, quad, smp, [{ u: w & 1 ? -BED_WIDE : -hw, lift: TRAM_LIFT }, ...middle, { u: w & 2 ? BED_WIDE : hw, lift: TRAM_LIFT }], color, hw,
        roadCode(0, false, 0, st === TRACK.ballast, st === TRACK.sett, KIND.tram) | (st === TRACK.grass ? 1 : 0), H, undefined,
        (s0, s1) => tr.at((s0 + s1) / 2) !== st || (hw === BED && !!wideBed && wideBed.at((s0 + s1) / 2) !== w));
    }
    // Na vnější straně první větve výhybky je zářez široký jako původní lože.
    // Asfalt je o 15 cm užší. Doplň jen kraj, bez změny sklonu pod kolejnicemi.
    if (junction && r.id === 30079447) {
      const end = 12.7; // první úsek OSM k uzlu (475,7, −911,4) před vyhlazením osy
      strip(bufs, quad, smp, [{ u: BED, lift: TRAM_LIFT }, { u: trackHalf(TRACK.ballast), lift: TRAM_LIFT }],
        trackColor(TRACK.road), BED, roadCode(0, false, 0, false, false, KIND.tram), H, undefined,
        (a, b) => a >= end || tr.at((a + b) / 2) !== TRACK.road || !!(wideBed && wideBed.at((a + b) / 2) & 2));
    }
    // mezera k pásu souběžné koleje: každá kolej vyplní svou polovinu
    if (beside.length) {
      const wide = samplePolyline(line, [...tr.breaks, ...pairBreaks(line), ...(wideBed?.breaks ?? [])], H, 16, 0.04);
      for (const side of [1, -1] as const) {
        const reach = wide.map((a) => besideTrack(beside, a.x, a.z, a.rz, -a.rx, side)?.d ?? 0);
        for (let k = 0; k + 1 < wide.length; k++) {
          const a = wide[k], b = wide[k + 1], st = tr.at((a.s + b.s) / 2), hw = trackHalf(st), 
            // u výhybky se pásy rozcházejí: jeden konec se ještě překrývá, výplň k němu dojde klínem
            half = (q: Sample, d: number) => d ? Math.max(hw, d / 2) : axes.distance(q.x + q.rx * (hw + 1) * side, q.z + q.rz * (hw + 1) * side) < hw ? hw : 0,
            ea = half(a, reach[k]), eb = half(b, reach[k + 1]);
          // rozšířený pás sahá k souběžné koleji sám
          if (hw === BED && wideBed && wideBed.at((a.s + b.s) / 2) & (side > 0 ? 2 : 1)) continue;
          if (!ea || !eb || Math.max(ea, eb) <= hw + 0.02) continue;
          // mezi kolejemi ve vozovce asfalt je a na něm dělicí čára, výplň by ji zakryla
          if (drawnLane(a.x + a.rx * ea * side, a.z + a.rz * ea * side) && drawnLane(b.x + b.rx * eb * side, b.z + b.rz * eb * side)) continue;
          const buf = bufs[quad((a.x + b.x) / 2, (a.z + b.z) / 2)], code = roadCode(0, false, 0, st === TRACK.ballast, st === TRACK.sett, KIND.tram) | (st === TRACK.grass ? 1 : 0);
          const at = (q: Sample, u: number) => { const x = q.x + q.rx * u * side, z = q.z + q.rz * u * side; return buf.v(x, H(x, z) + TRAM_LIFT, z, trackColor(st), u * side, q.s, hw, code, 1); };
          const a0 = at(a, hw), a1 = at(a, ea), b0 = at(b, hw), b1 = at(b, eb);
          if (side > 0) buf.idx.push(a0, a1, b0, a1, b1, b0); else buf.idx.push(a1, a0, b1, a0, b0, b1);
        }
      }
    }
    // klín mezi kolejemi, které se u výhybky rozcházejí: dvojice výš ho nevyplní, protože nejsou souběžné
    fillAlong(line, H, tr.breaks, (x, z, dx, dz) => [1, -1].some((sg) => axes.distance(x - dz * sg * (TRACK_EDGE + GAP_FILL), z + dx * sg * (TRACK_EDGE + GAP_FILL)) <= TRACK_EDGE), (q, sg) => {
      const st = tr.at(q.s);
      if ((st !== TRACK.road && st !== TRACK.sett) || besideTrack(beside, q.x, q.z, q.rz, -q.rx, sg)) return null;
      const g = gapTo((u) => u < TRACK_EDGE + 0.05 ? Infinity : axes.distance(q.x + q.rx * u * sg, q.z + q.rz * u * sg), TRACK_EDGE, GAP_FILL);
      return g > 0 && g < Infinity ? g : 0;
    }, (a, b, ga, gb, sg) => {
      if (!ga && !gb) return;
      const m = TRACK_EDGE + Math.max(ga, gb) / 2, x = a.x + a.rx * m * sg, z = a.z + a.rz * m * sg, st = tr.at((a.s + b.s) / 2);
      if (drawnLane(x, z)) return;
      const buf = bufs[quad(x, z)], v = (q: Sample, u: number) => { const px = q.x + q.rx * u * sg, pz = q.z + q.rz * u * sg; return buf.v(px, H(px, pz) + TRAM_LIFT - 0.004, pz, trackColor(st), u * sg, q.s, TRACK_EDGE, roadCode(0, false, 0, false, st === TRACK.sett, KIND.tram), 1); };
      const a0 = v(a, TRACK_EDGE - 0.05), a1 = v(a, TRACK_EDGE + ga + 0.05), b0 = v(b, TRACK_EDGE - 0.05), b1 = v(b, TRACK_EDGE + gb + 0.05);
      if (sg > 0) buf.idx.push(a0, a1, b0, a1, b1, b0); else buf.idx.push(a0, b0, a1, a1, b0, b1);
    });
    // v křížení a ve výhybce ještě jednou samotné kolejnice, aby je nepřekryla dlažba druhé koleje
    // Dvě větve se sbíhají přímo na hranici dlaždic.
    const over = railOverlaps(r.p, junction ? [...trams, ...(inp.edgeRails ?? []).filter(q => isTram(q) && q.id !== r.id).map(q => q.p)] : trams);
    if (!over) continue;
    // na konci výhybky sjede hlava na úroveň pásu, schod 3 cm by kolejnici v pohledu podél koleje zlomil
    const ramp = headRamp(over.breaks, over.at), from = bufs.map((b) => b.road.length / 4);
    const heads = samplePolyline(line, [...bends, ...over.breaks, ...ramp.breaks], H, junction ? 1 : 16, 0.04, [], 1.25);
    for (let st: number = TRACK.ballast; st <= (inp.grassTrack ? TRACK.grass : TRACK.sett); st++) {
      const hw = trackHalf(st), color = trackColor(st);
      for (const side of [-1, 1]) {
        const us = side < 0 ? [-RAIL_HEAD.to, -RAIL_HEAD.from] : [RAIL_HEAD.from, RAIL_HEAD.to];
        strip(bufs, quad, heads, us.map((u) => ({ u, lift: TRAM_LIFT + RAIL_HEAD.lift })), color, hw,
          roadCode(0, false, 0, st === TRACK.ballast, st === TRACK.sett, KIND.tram) | (st === TRACK.grass ? 1 : 0), H, undefined,
          (s0, s1) => tr.at((s0 + s1) / 2) !== st || !ramp.lift((s0 + s1) / 2));
      }
    }
    for (const [q, b] of bufs.entries()) for (let i = from[q]; i < b.road.length / 4; i++) b.pos[i * 3 + 1] -= (RAIL_HEAD.lift - 0.003) * (1 - ramp.lift(b.road[i * 4 + 1]));
  }
  // kolejiště nádraží: všechny koleje z OSM na štěrku; ve výhybkách leží pásy nad sebou po 4 mm a kolejnice až nad nimi
  const yard = inp.rails.filter((r) => r.t === 'rail' && (!r.bridge || seifertovaRails.has(r.id) || noveSpojeniRails.has(r.id)) && !r.tunnel && r.p.length >= 4 && (paintedRails.has(r.id) || noveSpojeniRails.has(r.id) || Array.from({ length: r.p.length / 2 }, (_, i) => i * 2).some((i) => inRailYard(r.p[i], r.p[i + 1]))));
  // Negrelliho viadukt: dlaždice vzorkuje celé osy (řezy v lomech pak sousedé sdílí) a kreslí jen díly, jejichž střed v ní leží
  const deck = inp.bridgeRails?.length ? negrelliDeck(inp.bridgeRails, { heightAt: H, waterLevelAsl: inp.grid?.waterLevelAsl ?? 185.1 }) : undefined;
  const { minX, minZ, maxX, maxZ } = inp.rect;
  // buď všechny osy, nebo žádná: s částí by se u výhybek spojovaly jinak než v sousední dlaždici
  const all = (deck?.lines ?? []).map(({ p }) => p);
  const onDeckRails = all.some((p) => p.some((v, i) => i % 2 === 0 && i > 0
    && Math.max(v, p[i - 2]) >= minX && Math.min(v, p[i - 2]) <= maxX && Math.max(p[i + 1], p[i - 1]) >= minZ && Math.min(p[i + 1], p[i - 1]) <= maxZ)) ? all : [];
  if (yard.length || onDeckRails.length) {
    const near = (inp.edgeRails ?? []).filter((r) => r.t === 'rail' && !r.bridge && !r.tunnel).map((r) => r.p);
    // koleje na deskách se zvedají jinak než pozemní, proto se s nimi nespojují
    // koleje viaduktu první: jejich pořadí (výška hlav) nezávisí na tom, co leží v dlaždici pod nimi
    const group = onDeckRails.map(() => 2).concat(yard.map((r) => noveSpojeniRails.has(r.id) ? 1 : 0));
    const lines = joinTracks([...onDeckRails, ...curveTracks([...yard.map((r) => r.p), ...near]).slice(0, yard.length)], group), over = lines.map((p) => railOverlaps(p, lines)), rank: number[] = [];
    lines.forEach((p, i) => {
      const used = new Set<number>();
      for (let j = 0; j < i; j++) if (over[i] && over[j] && boxesMeet(p, lines[j], RAIL_NEAR) && railOverlaps(p, [lines[j]])) used.add(rank[j]);
      rank[i] = 0;
      while (used.has(rank[i])) rank[i]++;
    });
    // Nad Seifertovou a na estakádě leží koleje na desce, ne na vyhlazeném terénu.
    const raised = { heightAt: H, waterLevelAsl: inp.grid?.waterLevelAsl ?? 185.1 };
    const seifertova = (x: number, z: number) => Math.max(H(x, z), seifertovaArea(x, z) ? seifertovaLevel(x, z, raised) ?? -Infinity : -Infinity);
    // Na estakádu se zvedají jen její koleje: pod deskou vedou na zemi jiné.
    const nove = (x: number, z: number) => noveSpojeniArea(x, z) ? Math.max(H(x, z), noveSpojeniLevel(raised)) : seifertova(x, z);
    const top = TRAM_LIFT + Math.max(...rank) * YARD_STEP, code = roadCode(0, false, 0, true, false, KIND.tram);
    lines.forEach((p, i) => {
      const onNove = group[i] === 1, onViaduct = group[i] === 2;
      const Y = onViaduct ? (x: number, z: number) => Math.max(H(x, z), deck!.level(x, z) ?? -Infinity) : onNove ? nove : seifertova;
      const onBridge = (x: number, z: number) => onViaduct || seifertovaArea(x, z) || onNove && noveSpojeniArea(x, z);
      const line = simplifyLine(p, 0.03), lift = TRAM_LIFT + rank[i] * YARD_STEP;
      // vlastní hlavy potřebuje jen kolej, přes kterou leží pás s vyšším pořadím
      // Nad Seifertovou se výška láme podél i napříč: hustší vzorky a sloupce u hlav, jinak se sousední pásy překrývají.
      // body po 3 m jen v úseku desky: jinde zůstávají dlouhé díly
      const dense: number[] = [];
      for (let k = 2, at = 0; k < line.length; k += 2) {
        const len = Math.hypot(line[k] - line[k - 2], line[k + 1] - line[k - 1]);
        for (let d = 0; d < len; d += 3) if (onBridge(line[k - 2] + (line[k] - line[k - 2]) * d / len, line[k - 1] + (line[k + 1] - line[k - 1]) * d / len)) dense.push(at + d);
        at += len;
      }
      const onDeck = dense.length > 0;
      // Na rampách desky se pásy liší o víc než 4 mm mezi pořadími, proto tam hlavy nad všemi sousedy.
      const hit = railOverlaps(p, lines.filter((_, j) => onDeck ? j !== i : rank[j] > rank[i]));
      const smp = samplePolyline(line, dense, Y, 90, 0.08);
      const elsewhere = onViaduct ? (s0: number, s1: number) => {
        const [x, z] = pointAt(line, (s0 + s1) / 2);
        return x < minX || x >= maxX || z < minZ || z >= maxZ;
      } : undefined;
      strip(bufs, quad, smp, (onDeck ? [-1.6, 0, 1.6] : [-1.6, 1.6]).map((u) => ({ u, lift })), C.ballast, 1.6, code, Y, undefined, elsewhere);
      if (!hit) return;
      const heads = samplePolyline(line, [...dense, ...hit.breaks], Y, 90, 0.08);
      for (const side of [-1, 1]) {
        const us = side < 0 ? [-RAIL_HEAD.to, -RAIL_HEAD.from] : [RAIL_HEAD.from, RAIL_HEAD.to];
        strip(bufs, quad, heads, us.map((u) => ({ u, lift: top + RAIL_HEAD.lift })), C.ballast, 1.6, code, Y, undefined, (s0, s1) => !hit.at((s0 + s1) / 2) || !!elsewhere?.(s0, s1));
      }
    });
  }
  // přechody v uzlech silnic (zebra napříč vozovkou)
  for (const c of inp.crossings) {
    const fx = Math.sin(c.h), fz = Math.cos(c.h);
    const rx = -fz, rz = fx;
    const hw = c.w / 2;
    // pás podél osy přechodu (napříč silnicí), pruhy zebry jdou po jeho délce
    quadStrip(bufs, quad, c.x - rx * hw, c.z - rz * hw, c.x + rx * hw, c.z + rz * hw, 3.2, CROSSING_LIFT, C.asphalt, roadCode(0, false, 0, false, false, KIND.zebra), H, onTracks([c.x - rx * hw, c.z - rz * hw, c.x + rx * hw, c.z + rz * hw]));
    void fx;
  }
  // stopčáry semaforů; kolejnice i na mostovce, kde je TrackAxes pro chodce vynechávají
  const railAxes = new TrackAxes(inp.rails.map((r) => (r.t === 'tram' ? { ...r, bridge: undefined, tunnel: undefined } : r)));
  for (const st of inp.stops) {
    if (inp.hiddenStops ? inp.hiddenStops.has(st) : crossedStopLine(st, inp.stops)) continue;
    const fx = Math.sin(st.h), fz = Math.cos(st.h);
    const rx = -fz, rz = fx;
    // u srovnané ulice zůstane konec čáry pod hranou vedlejší, vyšší ulice na své
    const mid = H(st.x + rx * (st.u0 + st.u1 - 0.3) / 2, st.z + rz * (st.u0 + st.u1 - 0.3) / 2);
    const level = streetNear(inp.grid?.cut, st.x, st.z) === 1;
    const end = stopLineEnd(st);
    const ax = st.x + rx * st.u0, az = st.z + rz * st.u0, bx = st.x + rx * end, bz = st.z + rz * end;
    const height = (x: number, z: number) => { const y = H(x, z); return level && Math.abs(y - mid) > OTHER_STREET ? mid : y; };
    const code = roadCode(0, false, 0, false, false, KIND.stopline), len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / (len || 1), uz = (bz - az) / (len || 1);
    // u ústí Čechova mostu se sbíhá tolik kolejí, že čáry působily přeškrtaně: končí před pásem trati
    // u obou konců Čechova mostu je vozovka užší než cesty v grafu: čára končí u obrubníku
    const atMouth = Math.hypot((ax + bx) / 2 - CECH_MOUTH.x, (az + bz) / 2 - CECH_MOUTH.z) <= CECH_MOUTH.r;
    const clear = (s: number) => [-0.25, 0, 0.25].every((v) => {
      const x = ax + ux * s + fx * v, z = az + uz * s + fz * v;
      return inp.cech?.roadAt?.(x, z) !== false && (!atMouth || railAxes.distance(x, z) > BED);
    });
    const onCech = !!inp.cech?.roadAt && [0, len / 2, len].some((s) => inp.cech!.roadAt!(ax + ux * s, az + uz * s) !== null);
    const runs: [number, number][] = atMouth || onCech ? paintRuns(len, clear) : [[0, len]];
    for (const [s0, s1] of runs) quadStrip(bufs, quad, ax + ux * s0, az + uz * s0, ax + ux * s1, az + uz * s1, 0.5, 0.07, C.white, code, height);
  }
  // Šipka má vlastní obrys, nikoli celý obdélník zakrývající asfalt; je v téže dávce jako stopčára.
  for (const a of inp.arrows ?? []) {
    const b = bufs[quad(a.x, a.z)], fx = Math.sin(a.h), fz = Math.cos(a.h);
    const vertex = (u: number, v: number) => {
      u *= Math.min(1, a.width / 2.7);
      const x = a.x - fz * u + fx * v, z = a.z + fx * u + fz * v;
      return b.v(x, H(x, z) + 0.074, z, C.white, u, v, 1, KIND.arrow << 8, 1);
    };
    const poly = (...points: [number, number][]) => {
      const ids = points.map(([u, v]) => vertex(u, v));
      for (let i = 1; i + 1 < ids.length; i++) {
        const [u, v] = points[0], [p, q] = points[i], [r, s] = points[i + 1];
        if ((p-u)*(s-v) > (q-v)*(r-u)) b.idx.push(ids[0], ids[i], ids[i+1]);
        else b.idx.push(ids[0], ids[i+1], ids[i]);
      }
    };
    const tip = a.turns & 2 ? 1.05 : -0.3;
    poly([-0.13,-2.3], [0.13,-2.3], [0.13,tip], [-0.13,tip]);
    if (a.turns & 2) poly([-0.53,1.05], [0.53,1.05], [0,2.4]);
    for (const side of [-1, 1]) if (a.turns & (side < 0 ? 1 : 4)) {
      poly([-0.13*side,-0.5], [0.13*side,-0.7], [0.59*side,0.12], [0.59*side,0.46]);
      poly([0.57*side,-0.13], [1.13*side,0.74], [0.42*side,0.77]);
    }
  }
  if (patches.length) addPlatformPatches(bufs, quad, H, patches);
  const kampa = kampaCuts(inp.roads).map(p => ({ p, box: bounds(p) }));
  if (kampa.length) for (const b of bufs) clipRoadSurfaces(b, kampa, inp.height, DRIVEN);
  const wall = kampaWallCut(inp.roads);
  if (wall) for (const b of bufs) clipRoadSurfaces(b, [{ p: wall, box: bounds(wall) }], inp.height, WALKED);
  if (inp.roads.some((r) => r.id === UJEZD_STREET)) { const p = ujezdStation(); for (const b of bufs) clipRoadSurfaces(b, [{ p, box: bounds(p) }], inp.height); }
  if (inp.grid) for (const b of bufs) {
    conformToTerrain(b, inp.grid, b.base, undefined, (x, z) => top.at(x, z) + TRAM_LIFT - PAVING_LIFT);
    if (b.clipped) conformToTerrain(b, inp.grid, 0, b.base); // kusy vozovky po ořezu mají nové vrcholy
  }
  if (R.minX === -1000 && R.minZ === 1500) {
    closePalackehoRoadSeam(bufs[quad(-525, 1630)]);
    joinRasinSeam(bufs[quad(-519, 1660)]);
  }
  if (onPlate) raised.forEach((b, i) => bufs[i].append(b));
  addRailPlatforms(bufs, quad, R, inp.height, { paving: C.pedestrian, slab: C.concrete, line: C.white, wall: C.curb,
    pavingCode: roadCode(PLATFORM_TILES, false, 0, false, false, KIND.sidewalk), plainCode: curbCode });
  if (!axes.empty) liftZebras(bufs, axes);
  // Schody mají vlastní vodorovné stupně, conformToTerrain by je přizpůsobil sklonu terénu.
  if (castleSteps.length) {
    const grid = inp.grid && { ...inp.grid, waterLevelAsl: 0 };
    const profile = buildCastleStairs(grid ? (x, z) => sampleHeight(grid, x, z) : H);
    const colors = { plaster: hex('#fff3db'), stone: hex('#978b79'), iron: hex('#272a2a'), glass: hex('#ecd69c') };
    for (const range of castleSteps) {
      const [x,z] = castlePath.point((range[0]+range[1])/2);
      const mesh = bufs[quad(x,z)];
      for (const face of castlePath.floorFaces(profile, ...range)) addStairFace(mesh, face, castleColors);
      castleWallFaces(profile, range, (kind, points) => {
        const [a,b,c,d] = points.map(p => mesh.v(p.x,p.y,p.z,colors[kind],0,p.s,1,CONTINUOUS_CURB,1));
        mesh.idx.push(a,b,c,a,c,d);
      });
    }
  }
  if (stairs.length) {
    const grid = inp.grid && { ...inp.grid, waterLevelAsl: 0 };
    const profile = buildNusleStairs(grid ? (x, z) => sampleHeight(grid, x, z) : H);
    for (const [a, b] of stairs) for (const face of nusleFaces(profile, a, b, H)) {
      const mesh = bufs[quad(face.points.reduce((sum, p) => sum + p.x, 0) / 4,
        face.points.reduce((sum, p) => sum + p.z, 0) / 4)];
      addStairFace(mesh, face);
    }
  }
  // dlažba jen v dlaždici, které křižovatka patří
  if (cech && bufs.map((b) => paintCechSett(b, cech)).includes(true)) {
    for (const b of bufs) sinkCechWalls(b, cech);
    floorCechSett(bufs, quad, cech);
  }
  return bufs.map((b) => (b.idx.length ? {
    position: new Float32Array(b.pos), color: new Uint8Array(b.col), road: new Float32Array(b.road), mask: new Uint8Array(b.mask), lane: new Uint16Array(b.lane), index: new Uint32Array(b.idx),
  } : null));
}

const stairColors = { tread: hex('#a39b90'), landing: hex('#b4ab9c'), riser: hex('#70685d'), rail: hex('#37624d') };
const castleColors = { ...stairColors, tread: hex('#d4cbbb'), riser: hex('#817665'), rim: hex('#c9beab') };
function addStairFace(b: Buf, { points, kind }: StairFace, colors: typeof stairColors & { rim?: RGB } = stairColors): void {
  const rail = kind === 'rail';
  const code = (rail ? KIND.stairRail : kind === 'riser' ? KIND.curb : KIND.footway) << 8;
  // Zdola jsou vidět jen čela. Horní hranu zesvětlíme bez dalších trojúhelníků.
  const tone = (y: number) => kind === 'riser' && colors.rim && y > points[0].y ? colors.rim : colors[kind];
  const [a, c, d, e] = points.map(p => b.v(p.x, p.y, p.z, tone(p.y), p.u, p.s,
    rail ? 0 : Math.max(...points.map(q => Math.abs(q.u))), code, 1));
  b.idx.push(a, c, d, a, d, e);
  if (rail) b.idx.push(a, d, c, a, e, d);
}

/**
 * Rozdělí vodorovné trojúhelníky pásů podle trojúhelníků mřížky terénu (buňka `cell`, úhlopříčka (i,j)–(i+1,j+1)
 * jako `terrainSurface`) a nové vrcholy posadí na terén se stejným zvednutím, jaké mají vrcholy původního
 * trojúhelníku. Rovná plocha silnice mezi vzorky jinak podbíhá hřbety a úhlopříčky terénu a terén jí prosvítá
 * jako trojúhelníkové skvrny (Smetanovo nábřeží u Novotného lávky, #211). Dělí se všechny vodorovné trojúhelníky
 * jen tam, kde je rovina pásu někde níž než CONFORM_GAP nad terénem; na hraně s nerozděleným sousedem pak vznikne
 * jen malý schod (půdorysně se hrany kryjí, takže bez díry). Svislé stěny (obrubníky) zůstanou. Trojúhelníky před `from`
 * jsou hotové z dřívějšího volání, pod `floor` (vozovku) nový vrchol neklesne.
 */
/** nejmenší výška povrchu pásu nad terénem (m); trojúhelník, který je někde níž, se rozdělí podle terénu */
export const CONFORM_GAP = 0.015;
/** rozdíl odstupu od země v jednom trojúhelníku, od kterého už nejde o pás ležící na zemi (m) */
const STEEP = 0.5;
/** skok země na okraji zářezu (streetCut.ts) proti pásu ulice (m) */
const CLIFF = 0.6;
/** největší zvednutí vrcholů (m); trojúhelník, kterému chybí víc, se rozdělí podle terénu */
export const CONFORM_RAISE = 0.04;

/** nejmenší výška úsečky (a → b) nad terénem v průsečících s čarami mřížky va + (vb − va)·t = celé číslo */
function crossMin(va: number, vb: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, g: TerrainGrid, m: number): number {
  if (va === vb) return m;
  const k1 = Math.floor(Math.max(va, vb)), inv = 1 / (vb - va);
  for (let k = Math.ceil(Math.min(va, vb)); k <= k1; k++) {
    const t = (k - va) * inv;
    const d = ay + (by - ay) * t - terrainSurface(g, ax + (bx - ax) * t, az + (bz - az) * t);
    if (d < m) m = d;
  }
  return m;
}

/** nejmenší výška hrany nad terénem: průsečíky s x = konst., z = konst. a úhlopříčkou fx − fz = konst. */
function edgeMin(ax: number, ay: number, az: number, bx: number, by: number, bz: number, g: TerrainGrid, m: number): number {
  const fa = (ax - g.x0) / g.cell, fb = (bx - g.x0) / g.cell, ga = (az - g.z0) / g.cell, gb = (bz - g.z0) / g.cell;
  m = crossMin(fa, fb, ax, ay, az, bx, by, bz, g, m);
  m = crossMin(ga, gb, ax, ay, az, bx, by, bz, g, m);
  return crossMin(fa - ga, fb - gb, ax, ay, az, bx, by, bz, g, m);
}

/** nejmenší výška roviny trojúhelníku (i0, i1, i2) nad terénem: vrcholy, průsečíky hran s čarami mřížky a uzly uvnitř */
function minGap(P: number[], i0: number, i1: number, i2: number, g: TerrainGrid): number {
  const x0 = P[i0 * 3], y0 = P[i0 * 3 + 1], z0 = P[i0 * 3 + 2], x1 = P[i1 * 3], y1 = P[i1 * 3 + 1], z1 = P[i1 * 3 + 2];
  const x2 = P[i2 * 3], y2 = P[i2 * 3 + 1], z2 = P[i2 * 3 + 2];
  let m = Math.min(y0 - terrainSurface(g, x0, z0), y1 - terrainSurface(g, x1, z1), y2 - terrainSurface(g, x2, z2));
  m = edgeMin(x0, y0, z0, x1, y1, z1, g, m);
  m = edgeMin(x1, y1, z1, x2, y2, z2, g, m);
  m = edgeMin(x2, y2, z2, x0, y0, z0, g, m);
  // uzly uvnitř
  const det = (z1 - z2) * (x0 - x2) + (x2 - x1) * (z0 - z2);
  if (Math.abs(det) > 1e-9) {
    const ix0 = Math.ceil((Math.min(x0, x1, x2) - g.x0) / g.cell), ix1 = Math.floor((Math.max(x0, x1, x2) - g.x0) / g.cell);
    const iz0 = Math.ceil((Math.min(z0, z1, z2) - g.z0) / g.cell), iz1 = Math.floor((Math.max(z0, z1, z2) - g.z0) / g.cell);
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      const x = g.x0 + ix * g.cell, z = g.z0 + iz * g.cell;
      const a = ((z1 - z2) * (x - x2) + (x2 - x1) * (z - z2)) / det, b = ((z2 - z0) * (x - x2) + (x0 - x2) * (z - z2)) / det, c = 1 - a - b;
      if (a < 0 || b < 0 || c < 0) continue;
      const d = a * y0 + b * y1 + c * y2 - terrainSurface(g, x, z);
      if (d < m) m = d;
    }
  }
  return m;
}

/** okolí ústí Čechova mostu, kde stopčáry nevedou přes koleje */
const CECH_MOUTH = { x: -335, z: -712, r: 50 };

/** úseky čáry délky `len`, kde `clear` platí; zbytky kratší než `min` se nekreslí */
export function paintRuns(len: number, clear: (s: number) => boolean, min = 1.2): [number, number][] {
  const n = Math.max(1, Math.ceil(len / 0.05)), runs: [number, number][] = [];
  let from = -1;
  for (let i = 0; i <= n + 1; i++) {
    const on = i <= n && clear(len * i / n);
    if (on && from < 0) from = i;
    else if (!on && from >= 0) {
      const s0 = len * from / n, s1 = len * (i - 1) / n;
      if (s1 - s0 >= min) runs.push([s0, s1]);
      from = -1;
    }
  }
  return runs;
}

/**
 * Zebra přes koleje: pás koleje i zebra kopírují terén každý po svých úsecích, takže se jejich plochy ve svahu prolínaly
 * a z pruhů zbyly útržky. Vrcholy zebry u kolejí se proto zvednou nad skutečnou plochu pásu.
 */
export function liftZebras(bufs: Buf[], axes: TrackAxes): void {
  const CELL = 2, OVER = 0.008, cells = new Map<number, [Buf, number][]>(), key = (i: number, j: number) => (i + 32768) * 65536 + j + 32768;
  for (const b of bufs) for (let i = 0; i * 4 < b.road.length; i++) {
    if (b.road[i * 4 + 3] >> 8 !== KIND.zebra || axes.distance(b.pos[i * 3], b.pos[i * 3 + 2]) > 2.2) continue;
    const k = key(Math.floor(b.pos[i * 3] / CELL), Math.floor(b.pos[i * 3 + 2] / CELL)), c = cells.get(k);
    if (c) c.push([b, i]); else cells.set(k, [[b, i]]);
  }
  if (!cells.size) return;
  for (const b of bufs) for (let t = 0; t < b.idx.length; t += 3) {
    const v = [b.idx[t] * 3, b.idx[t + 1] * 3, b.idx[t + 2] * 3], P = b.pos;
    if (b.road[b.idx[t] * 4 + 3] >> 8 !== KIND.tram) continue;
    const [x0, z0, x1, z1, x2, z2] = v.flatMap((i) => [P[i], P[i + 2]]), d = (z1 - z2) * (x0 - x2) + (x2 - x1) * (z0 - z2);
    if (Math.abs(d) < 1e-6) continue;
    for (let i = Math.floor(Math.min(x0, x1, x2) / CELL); i <= Math.floor(Math.max(x0, x1, x2) / CELL); i++) for (let j = Math.floor(Math.min(z0, z1, z2) / CELL); j <= Math.floor(Math.max(z0, z1, z2) / CELL); j++) {
      for (const [q, n] of cells.get(key(i, j)) ?? []) {
        const x = q.pos[n * 3], z = q.pos[n * 3 + 2], a = ((z1 - z2) * (x - x2) + (x2 - x1) * (z - z2)) / d, c = ((z2 - z0) * (x - x2) + (x0 - x2) * (z - z2)) / d;
        if (a < -0.01 || c < -0.01 || a + c > 1.01) continue;
        q.pos[n * 3 + 1] = Math.max(q.pos[n * 3 + 1], P[v[0] + 1] * a + P[v[1] + 1] * c + P[v[2] + 1] * (1 - a - c) + OVER);
      }
    }
  }
}

/** Cesta, která leží na zemi, by na okraji zářezu ulice spadla svisle dolů: končí nahoře u koruny zídky. */
function dropCliffs(b: Buf, cut: NonNullable<TerrainData['cut']>): void {
  const P = b.pos, inside = (i: number) => inStreetCut(cut, P[i * 3], P[i * 3 + 2]);
  const cliff = (i: number, j: number) => { const dy = P[i * 3 + 1] - P[j * 3 + 1]; return Math.abs(dy) > CLIFF && Math.abs(dy) > 0.8 * Math.hypot(P[i * 3] - P[j * 3], P[i * 3 + 2] - P[j * 3 + 2]) && inside(i) !== inside(j); };
  const out: number[] = [];
  for (let t = 0; t < b.idx.length; t += 3) {
    const [i, j, k] = [b.idx[t], b.idx[t + 1], b.idx[t + 2]];
    if ((b.road[i * 4 + 3] >> 8) !== KIND.footway || !(cliff(i, j) || cliff(j, k) || cliff(k, i))) out.push(i, j, k);
  }
  b.idx = out;
}

/** Klín mezi asfaltem výjezdu z Palackého mostu a sousedním pásem trati. */
function closePalackehoRoadSeam(buffer: Buf): void {
  const x0 = -525.96, x1 = -524.82, z0 = 1629.25, z1 = 1632.15;
  const top = new PavingTop([buffer], [[x0, z0, x1, z1]], [], new Set([KIND.carriage, KIND.tram]));
  // Vynecháme nižší povrch pod předmostím. Přesah končí pod povrchem obou pásů.
  const minY = 11.9, step = 0.01, overlap = 0.025;
  const row = (z: number) => {
    const high = (x: number) => top.at(x, z) > minY;
    if (!high(x0) || !high(x1)) return null;
    let left = x0, right = x1;
    while (left + step < right && high(left + step)) left += step;
    while (right - step > left && high(right - step)) right -= step;
    return right - left > step * 2 ? { left: left - overlap, right: right + overlap } : null;
  };
  const code = roadCode(0, false, 0, false, false, KIND.carriage);
  const slice = (z: number, edges: NonNullable<ReturnType<typeof row>>) => {
    const y0 = top.at(edges.left, z), y1 = top.at(edges.right, z);
    if (Math.min(y0, y1) <= minY) return null;
    return { z, edges, y0, y1 };
  };
  const vertex = (x: number, y: number, z: number) => buffer.v(x, y - 0.006, z, C.asphalt, x, z, 50, code, 0);
  let before = row(z0);
  const count = Math.ceil((z1 - z0) / 0.05);
  for (let i = 1; i <= count; i++) {
    const a = z0 + (z1 - z0) * (i - 1) / count, b = z0 + (z1 - z0) * i / count;
    const after = row(b);
    const start = before ?? after, end = after ?? before;
    if (start && end) {
      const first = slice(a, start), last = slice(b, end);
      if (first && last) {
        const p = vertex(first.edges.left, first.y0, first.z), q = vertex(last.edges.left, last.y0, last.z);
        const r = vertex(last.edges.right, last.y1, last.z), s = vertex(first.edges.right, first.y1, first.z);
        buffer.idx.push(p, q, r, p, r, s);
      }
    }
    before = after;
  }
}

/** Poloha podél dělené hrany asfaltu mezi kolejemi u přechodu na Rašínově nábřeží. */
function rasinSeamStation(x: number, z: number): number | undefined {
  const dz = z - 1657.574, t = dz / 9.104;
  if (t >= -0.0002 && t <= 1.0002 && Math.abs(x - (-519.212 + 0.464 * t)) < 0.001) return t;
}

/** Dlouhá hrana asfaltu převezme body, které na ní už používá sousední pás trati. */
function joinRasinSeam(buffer: Buf): void {
  const { pos, idx: indices, road, mask, lane, col } = buffer;
  const cuts = new Map<number, { index: number; t: number }>();
  const cut = (index: number, t: number) => cuts.set(Math.round(t * 10000), { index, t });
  let longEdge: { triangle: number; a: number; b: number; c: number; reversed: boolean } | undefined;
  for (let k = buffer.base; k < indices.length; k += 3) {
    if (road[indices[k] * 4 + 3] >> 8 !== KIND.tram) continue;
    for (let i = 0; i < 3; i++) {
      const a = indices[k + i], b = indices[k + (i + 1) % 3];
      const ta = rasinSeamStation(pos[a * 3], pos[a * 3 + 2]), tb = rasinSeamStation(pos[b * 3], pos[b * 3 + 2]);
      if (ta === undefined || tb === undefined || a === b) continue;
      if (Math.abs(ta - tb) >= 0.999) {
        longEdge = { triangle: k, a, b, c: indices[k + (i + 2) % 3], reversed: ta > tb };
      } else {
        cut(a, ta);
        cut(b, tb);
      }
    }
  }
  if (!longEdge || cuts.size < 3) return;
  const { triangle, a, b, c, reversed } = longEdge;
  const sorted = [...cuts.values()].sort((p, q) => reversed ? q.t - p.t : p.t - q.t);
  const start = sorted[0], end = sorted[sorted.length - 1];
  if (Math.abs(start.t - end.t) < 0.999) return;
  // Sjednotí i konce. Dvě původní osy mohou ležet o poslední bit Float32 vedle sebe.
  for (let j = 0; j < 3; j++) {
    pos[a * 3 + j] = pos[start.index * 3 + j];
    pos[b * 3 + j] = pos[end.index * 3 + j];
  }
  const fan: number[] = [];
  let left = a;
  for (const { index: other, t } of sorted.slice(1, -1)) {
    const u = (t - start.t) / (end.t - start.t);
    const at = (data: number[], stride: number, j: number) => lerp(data[a * stride + j], data[b * stride + j], u);
    // Převezme přesnou polohu, ale ponechá příčné souřadnice materiálu svého pásu.
    const i = buffer.v(pos[other * 3], pos[other * 3 + 1], pos[other * 3 + 2],
      [at(col, 3, 0), at(col, 3, 1), at(col, 3, 2)], at(road, 4, 0), at(road, 4, 1), at(road, 4, 2),
      road[a * 4 + 3], at(mask, 1, 0) / 255, at(lane, 1, 0));
    fan.push(left, i, c);
    left = i;
  }
  fan.push(left, b, c);
  indices.splice(triangle, 3, ...fan);
}

export function conformToTerrain(b: Buf, g: TerrainGrid, from = 0, to = b.idx.length, floor?: (x: number, z: number) => number): void {
  const P = b.pos, all = b.idx, idx = from || to < all.length ? all.slice(from, to) : all, out: number[] = from ? all.slice(0, from) : [];
  const nv0 = P.length / 3;
  // 1) malý nedostatek výšky: zvednout vrcholy trojúhelníku (sousedům rovina jen stoupne, nové vrcholy nevznikají);
  //    velký: rozdělit podle terénu
  const raise = new Float64Array(nv0), split: number[] = [];
  for (let t = 0; t < idx.length; t += 3) {
    const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
    const x0 = P[i0 * 3], z0 = P[i0 * 3 + 2], x1 = P[i1 * 3], z1 = P[i1 * 3 + 2], x2 = P[i2 * 3], z2 = P[i2 * 3 + 2];
    if (Math.abs((x1 - x0) * (z2 - z0) - (x2 - x0) * (z1 - z0)) < 1e-4) continue;
    const r = CONFORM_GAP - minGap(P, i0, i1, i2, g);
    if (r <= 0) continue;
    if (r <= CONFORM_RAISE) for (const i of [i0, i1, i2]) raise[i] = Math.max(raise[i], r);
    else split.push(t);
  }
  for (let i = 0; i < nv0; i++) P[i * 3 + 1] += raise[i];
  const lift = new Float64Array(nv0);
  for (let i = 0; i < nv0; i++) lift[i] = P[i * 3 + 1] - terrainSurface(g, P[i * 3], P[i * 3 + 2]);
  const toSplit = new Set(split);
  const shared = new Map<number, number>();
  // vrchol mnohoúhelníku: x, z, barycentrické souřadnice v původním trojúhelníku
  type V = [number, number, number, number, number];
  const clip = (poly: V[], a: number, bb: number, c: number): V[] => {
    // ponechá část, kde a·fx + bb·fz + c ≥ 0 (fx, fz v buňkách mřížky)
    const res: V[] = [];
    const f = (v: V) => a * (v[0] - g.x0) / g.cell + bb * (v[1] - g.z0) / g.cell + c;
    for (let k = 0; k < poly.length; k++) {
      const p = poly[k], q = poly[(k + 1) % poly.length], fp = f(p), fq = f(q);
      if (fp >= -1e-9) res.push(p);
      if ((fp >= -1e-9) !== (fq >= -1e-9)) {
        const t = fp / (fp - fq);
        res.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t, p[3] + (q[3] - p[3]) * t, p[4] + (q[4] - p[4]) * t]);
      }
    }
    return res;
  };
  for (let t = 0; t < idx.length; t += 3) {
    const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
    const x0 = P[i0 * 3], z0 = P[i0 * 3 + 2], x1 = P[i1 * 3], z1 = P[i1 * 3 + 2], x2 = P[i2 * 3], z2 = P[i2 * 3 + 2];
    if (Math.abs((x1 - x0) * (z2 - z0) - (x2 - x0) * (z1 - z0)) < 1e-4) { out.push(i0, i1, i2); continue; }
    if (!toSplit.has(t)) { out.push(i0, i1, i2); continue; }
    const low = Math.max(CONFORM_GAP, Math.min(lift[i0], lift[i1], lift[i2])), off = Math.max(lift[i0], lift[i1], lift[i2]) - low;
    const tri: V[] = [[x0, z0, 1, 0, 0], [x1, z1, 0, 1, 0], [x2, z2, 0, 0, 1]];
    const fx0 = Math.floor((Math.min(x0, x1, x2) - g.x0) / g.cell), fx1 = Math.floor((Math.max(x0, x1, x2) - g.x0) / g.cell);
    const fz0 = Math.floor((Math.min(z0, z1, z2) - g.z0) / g.cell), fz1 = Math.floor((Math.max(z0, z1, z2) - g.z0) / g.cell);
    const pieces: V[][] = [];
    for (let iz = fz0; iz <= fz1; iz++) for (let ix = fx0; ix <= fx1; ix++) {
      // dolní trojúhelník buňky (u ≥ v): fz ≥ iz, fx ≤ ix + 1, (fx − ix) − (fz − iz) ≥ 0; horní (u ≤ v): fx ≥ ix, fz ≤ iz + 1, opačně
      let lo = clip(tri, 0, 1, -iz);
      lo = lo.length >= 3 ? clip(lo, -1, 0, ix + 1) : lo;
      lo = lo.length >= 3 ? clip(lo, 1, -1, iz - ix) : lo;
      if (lo.length >= 3) pieces.push(lo);
      let up = clip(tri, 1, 0, -ix);
      up = up.length >= 3 ? clip(up, 0, -1, iz + 1) : up;
      up = up.length >= 3 ? clip(up, -1, 1, ix - iz) : up;
      if (up.length >= 3) pieces.push(up);
    }
    if (pieces.length <= 1) { out.push(i0, i1, i2); continue; }
    // dlouhý trojúhelník může zářez ulice jen křížit, vrcholy pak má mimo něj
    const inCut = !!g.cut && (inStreetCut(g.cut, x0, z0) || inStreetCut(g.cut, x1, z1) || inStreetCut(g.cut, x2, z2) || pieces.some((q) => q.some((v) => inStreetCut(g.cut!, v[0], v[1]))));
    const vid = (v: V): number => {
      if (v[2] > 1 - 1e-9) return i0;
      if (v[3] > 1 - 1e-9) return i1;
      if (v[4] > 1 - 1e-9) return i2;
      // sdílené vrcholy (i se sousedním trojúhelníkem): stejné místo na milimetr, stejná výška a stejný pás
      const key = (Math.round(v[0] * 1000) & 0x1fffff) * 0x200000 + (Math.round(v[1] * 1000) & 0x1fffff);
      const under = terrainSurface(g, v[0], v[1]);
      // pás ulice nebo mostu, pod kterým zem prudce padá: zůstává rovný, odstup od země by z něj udělal bouli
      const flat = v[2] * P[i0 * 3 + 1] + v[3] * P[i1 * 3 + 1] + v[4] * P[i2 * 3 + 1];
      let y = off < STEEP && !inCut ? under + v[2] * lift[i0] + v[3] * lift[i1] + v[4] * lift[i2] : Math.max(under + low, flat);
      // za okrajem zářezu ulice je zem o metry výš, tam ji zakryje koruna zídky
      if (inCut && y - flat > CLIFF) y = flat;
      if (floor) y = Math.max(y, floor(v[0], v[1]));
      const known = shared.get(key);
      if (known !== undefined && Math.abs(P[known * 3 + 1] - y) < 1e-3 && b.road[known * 4 + 3] === b.road[i0 * 4 + 3] && b.lane[known] === b.lane[i0]) return known;
      const w = [v[2], v[3], v[4]], ii = [i0, i1, i2];
      const lin = (arr: number[], st: number, k: number) => w[0] * arr[ii[0] * st + k] + w[1] * arr[ii[1] * st + k] + w[2] * arr[ii[2] * st + k];
      const n = P.length / 3;
      P.push(v[0], y, v[1]);
      for (let k = 0; k < 3; k++) b.col.push(Math.round(lin(b.col, 3, k)));
      b.road.push(lin(b.road, 4, 0), lin(b.road, 4, 1), lin(b.road, 4, 2), b.road[i0 * 4 + 3]);
      b.mask.push(Math.round(lin(b.mask, 1, 0)));
      b.lane.push(b.lane[i0]);
      if (known === undefined) shared.set(key, n);
      return n;
    };
    for (const poly of pieces) {
      // plošky menší než 1 cm² vynechat (zbytky ořezu na hraně buňky)
      let area = 0;
      for (let k = 1; k + 1 < poly.length; k++) area += (poly[k][0] - poly[0][0]) * (poly[k + 1][1] - poly[0][1]) - (poly[k + 1][0] - poly[0][0]) * (poly[k][1] - poly[0][1]);
      if (Math.abs(area) < 2e-4) continue;
      const ids = poly.map(vid);
      for (let k = 1; k + 1 < ids.length; k++) out.push(ids[0], ids[k], ids[k + 1]);
    }
  }
  for (let i = to; i < all.length; i++) out.push(all[i]);
  b.idx = out;
}

export function roadGeoTransfer(list: (RoadGeo | null)[]): ArrayBuffer[] {
  const out: ArrayBuffer[] = [];
  for (const g of list) if (g) {
    out.push(g.position.buffer as ArrayBuffer, g.color.buffer as ArrayBuffer, g.road.buffer as ArrayBuffer, g.mask.buffer as ArrayBuffer, g.index.buffer as ArrayBuffer);
    if (g.footing) out.push(g.footing.rows.buffer as ArrayBuffer, g.footing.runs.buffer as ArrayBuffer);
    if (g.banks) out.push(g.banks.buffer as ArrayBuffer);
    if (g.islands) out.push(g.islands.buffer as ArrayBuffer);
    if (g.raised) out.push(g.raised.faces.buffer as ArrayBuffer, g.raised.index.buffer as ArrayBuffer);
    if (g.stefanik?.cut) out.push(...roadGeoTransfer([g.stefanik.cut]));
  }
  return out;
}
