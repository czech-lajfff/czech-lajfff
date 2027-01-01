import { onBarrandovWalk } from './barrandovApproach';
import { onBarrandovCycleUnderpass, onVltavskaUnderpass } from './underPaths';
import { embankmentHeight } from './strakonickaRamp';
import { inStrakonicka } from './strakonicka';
import { onStrakonickaCycleApproach, sporilovExitHint } from './deckProfiles';
import { isVinohradyTheatre, theatreWalls } from './vinohradyPlan';
import { antoninBody, korunaDrum, museumFront, squareRise, wiehlFills, wiehlGables } from './landmarkWalls';
import { isAntonin } from './antonin';
import { KORUNA, KORUNA_EAVE } from './koruna';
import { WIEHL, WIEHL_EAVE } from './wiehl';
import { isMorzinFront, MORZIN, morzinBodyTop, morzinWallProfile } from './morzinPalace';
import { isFlorencMuseum, museumWalls } from './florencMuseumPlan';
import { inPrubezna } from './prubezna';
import { lowerStreetHint } from './streetLevels';
import { landing, quaySteps, shed, southRail, southWall, tollhouse, tollhousePart, tollRect, tollWing } from './tollhousePlan';
import { strakaFence, strakaFenceHeight } from './strakaGarden';
import { blockSolid, castleBalconySolids, castleGateSlab, castleHallAxes, castleHallWalls, GATE_BLOCK } from './castle/castleMesh';
import type { Bore } from '../roads/tunnels';
import type { BuildingInfo } from './Buildings';
import type { ModelBox } from './modelBox';
import type { Terrain } from './Terrain';
import type { Bridges } from './Bridges';
import { canopyColumns, canopyPosts, canopySlab, isOpenCanopy } from './openCanopy';
import { isHiddenBuilding } from './landmarkRules';
import { ARCADE_CROSS_SIN, ARCADE_H, ARCADE_SINK, arcadeBayBounds, arcadeFloorAt, arcadeOpenings, arcadeSegments, arcadeSink, fitBuildingArcades, linkTop } from './arcades';
import { buildingBottom, containsBody, CUT_HALF, type Footprint } from './buildingContainment';
import { isCityWall, wallOpenings, wallSegments, wallTop } from './cityWalls';
import { inPassage, PASSAGE_H, wallPieces } from './passageShape';
import { gardenWall } from './castle/jirska';
import { BURGRAVE_WALL, burgraveSolids, burgraveSteps } from './burgraveWall';
import { LETNA_CHATEAU, letnaBayRing, letnaRect, letnaSteps } from './letnaSteps';
import { ANTONIN_NAVE, cheeks, halfPillar, halfStep, landing as antoninLanding, pillars, portalRect, porch, steps } from './antoninPlan';
import { isPetrinChurch, PETRIN_CHURCH, petrinSolids, petrinThreshold, threshold } from './petrinPlan';
import { RaisedRoads, type RaisedFaces } from './raisedRoads';
import { FootingMap, type Footing } from './footing';
import { bboxOf, GridIndex } from '../city/spatial';
import { pointInRing, type Polyline } from '../core/util';
import type { RoadRec } from '../data/types';
import { isArcade } from './passageRoad';
import { CASTLE_STAIR_WAY, buildCastleStairs, castlePath, castleWalls } from './castleStairs';
import type { StairProfile, StairRange } from './stairPath';
import { buildNusleStairs, nusleFloorAt, nusleRailSegments, nusleTileSpan, NUSLE_STAIR_WAY, type NusleProfile, type NusleRange } from './nusleStairs';
import { buildRoofIndex, indexedRoofHeight, roofGrid } from './roofIndex';
import { WADE_DEPTH } from './shoreWater';

/** nejvýš tolik metrů nad terénem je mostovka ještě ulice, ne most nad ní */
const STREET_DECK = 2.2;
const CELL = 16;
/** do kolika buněk obdélníku paprsku se hledá přímo; delší šikmý paprsek jde po vzorcích */
const RAY_BOX_CELLS = 12;

/** Úzký pruh za zídkou pod navýšeným nábřežím E. Beneše u Čechova mostu. */
function underBenesRoadEdge(x: number, z: number): boolean {
  if (x < -433 || x > -429.7 || z < -681.4 || z > -679.2) return false;
  const dx = x + 429.88, dz = z + 680.69;
  // Směr a kolmice k líci od (-429,88; -680,69) do (-432,58; -679,39).
  const along = (-2.70 * dx + 1.30 * dz) / 3;
  const inland = (-1.30 * dx - 2.70 * dz) / 3;
  return along >= -0.12 && along <= 3.12 && inland >= 0 && inland <= 0.65;
}

function groundResult(out: { y: number; water: boolean; bridge: boolean; level: number }, y: number, water = false, bridge = false, level = y) {
  out.y = y; out.water = water; out.bridge = bridge; out.level = level;
  return out;
}

export interface Seg {
  ax: number; az: number; bx: number; bz: number; base: number; top: number; topB?: number; id: number; endBase?: number;
  /** Opěra pod nájezdem zvednuté desky. */
  ramp?: boolean;
  /** Vazba na horní mez čekajícího zaměření IPR. */
  roofBuilding?: BuildingInfo;
  /** pracovní značky `segmentsNear` a kolizí částí: místo množin, které by vznikaly každý snímek */
  seen?: number; synced?: number;
  /** pořadí zápisu do kolizí (`mark`) */
  order?: number;
  /**
   * Stěna dočasné plochy (kluziště, trh, zahrádka), která se staví až podle data a vzdálenosti hráče. Hráče zastaví, ale
   * rozmístění stálých věcí (lampy) ji s `fixedOnly` nevidí, jinak by výsledek závisel na pořadí načítání.
   */
  temporary?: boolean;
  /** Zábradlí mostovky má po celé délce stejnou výšku nad šikmou deskou. */
  deckGuard?: true;
  /** Kolize se samostatně popsanou hranou úchopu nebo bez hrany úchopu. */
  noGrip?: true;
  /** Horní hrana kopíruje sklon sjezdu. Stěna zůstává překážkou pro kameru i pevné objekty. */
  slopedGuard?: true;
  /** tvar úseku pro `resolveIn`, plní `addSeg` */
  shape?: SegShape;
}
/**
 * Čísla úseku v objektu jednoho tvaru. Úseky vznikají na mnoha místech s různým pořadím polí a V8 pak při každém
 * čtení desetinného čísla vytvoří nový objekt (stovky kB na snímek při ověřování dveří). Když se výška úseku změní,
 * `updateIprTops` zároveň obnoví tuto kopii.
 */
export class SegShape {
  ax: number; az: number; bx: number; bz: number; base: number; top: number; topB: number; endBase: number; sloped: boolean;
  constructor(s: Seg) {
    this.ax = s.ax; this.az = s.az; this.bx = s.bx; this.bz = s.bz; this.base = s.base; this.top = s.top;
    this.topB = s.topB ?? s.top; this.endBase = s.endBase ?? s.base; this.sloped = s.endBase !== undefined;
  }
}
export interface GripEdge extends Seg {}
/** Slim obstacles that only vehicles collide with; pedestrian movement deliberately ignores this index. */
export interface VehicleObstacle { x: number; z: number; radius: number; base: number; top: number }
/** o kolik níž než deska už její plný parapet nepřekáží (m) */
const UNDER_PARAPET = 1;
/** o kolik výš než nohy smí být patro trati lanovky, aby na něj krok dosáhl (m) */
const RAIL_STEP = 0.3;
interface Floor { stair?: boolean; lip?: GripEdge; key: string; y: number; p: ArrayLike<number>; holes?: ArrayLike<number>[]; wallHeight?: number; underside?: number }
interface RoofChunk { key: string; data: Float32Array; indices: Int32Array; start: number; end: number }

/** o tolik smí předmět na ulici přesahovat její okraj (m) */
const EDGE_PROBE = [[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]] as const;
interface Box { x0: number; x1: number; z0: number; z1: number }
interface GroundWay extends Box { p: ArrayLike<number>; w: number }
interface GroundTile extends Box { ways: GroundWay[] }
const groundTile = (roads: readonly RoadRec[]): GroundTile => {
  const ways = roads.filter((r) => !r.layer && !r.bridge && !r.tunnel && !isArcade(r)).map(({ p, w }) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
    return { p, w, x0, x1, z0, z1 };
  });
  const tile: GroundTile = { ways, x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const w of ways) { tile.x0 = Math.min(tile.x0, w.x0); tile.x1 = Math.max(tile.x1, w.x1); tile.z0 = Math.min(tile.z0, w.z0); tile.z1 = Math.max(tile.z1, w.z1); }
  return tile;
};
const nearWay = (w: Box, s: Seg): boolean =>
  Math.min(s.ax, s.bx) <= w.x1 + 1 && Math.max(s.ax, s.bx) >= w.x0 - 1 && Math.min(s.az, s.bz) <= w.z1 + 1 && Math.max(s.az, s.bz) >= w.z0 - 1;

/** Zeď Hradu rozdělená otvory průchodů: vedle otvoru drží celá, nad ním od výšky průchodu. */
function hallPieces(s: Seg, axes: ReturnType<typeof castleHallAxes>): Seg[] {
  const len = Math.hypot(s.bx - s.ax, s.bz - s.az), dx = (s.bx - s.ax) / len, dz = (s.bz - s.az) / len, holes: [number, number, number][] = [];
  for (const { line, floor, half } of axes) for (const e of [0, 1]) {
    const x = line[e * 2] - s.ax, z = line[e * 2 + 1] - s.az, t = x * dx + z * dz, a = Math.max(0, t - half), b = Math.min(len, t + half);
    // průčelí modelu leží do metru od obrysu z OSM; stěna rovnoběžná s chodbou se jí jen dotýká
    if (Math.abs(x * dz - z * dx) < 1 && b - a > 0.01 && Math.abs((line[2] - line[0]) * dz - (line[3] - line[1]) * dx) > 0.5 * Math.hypot(line[2] - line[0], line[3] - line[1])) holes.push([a, b, floor[e]]);
  }
  holes.sort((p, q) => p[0] - q[0]);
  const out: Seg[] = [], piece = (a: number, b: number, base = s.base) => { if (b - a > 0.01) out.push({ ...s, ax: s.ax + dx * a, az: s.az + dz * a, bx: s.ax + dx * b, bz: s.az + dz * b, base }); };
  let from = 0;
  for (const [a, b, floor] of holes) { piece(from, a); piece(Math.max(from, a), b, floor + PASSAGE_H); from = Math.max(from, b); }
  piece(from, len);
  return out;
}

/** Tloušťka mostovky pro podhled, se kterou se počítá všude (Bridges kreslí desky nejvýš tak silné). */
const DECK_SLAB = 1.4;

/**
 * 2.5D kolize: obrysy budov jako úsečky v prostorové mřížce, výška povrchu = terén / mosty.
 * Úsečky se přidávají a odebírají po dlaždicích (addTile / removeTile) podle streamingu světa.
 */
/** pořadové číslo dotazu `segmentsNear`, společné pro všechny instance */
let segQuery = 0;

export class Collision {
  tramView?: (x:number,y:number,z:number,eye:number,arm:number,yaw:number,pitch:number)=>{eye:number;arm:number;pitch:number}|undefined;
  sportSurface?: (x: number, z: number) => number | undefined;
  rinkFloorAt?: (x: number, z: number) => number | undefined;
  /** Nízká krytina řezu terénu, vyhodnocená pouze pro chodce v její výšce. */
  quayInfillAt?: (x: number, z: number, hint: number) => number | undefined;
  crownAt?: (x: number, z: number, hint: number) => number | undefined;
  /** jen koruna nábřežní zdi; `crownAt` k ní přidává plochy památek */
  quayCrownAt?: (x: number, z: number, hint: number) => number | undefined;
  /** kde je koruna pod vyříznutým terénem pochozí plochou: terén tam není vidět, chodí se po koruně */
  sunkenCrown?: (x: number, z: number) => boolean;
  /** dlaždice, které přidaly korunu nábřeží a zaparkovaná auta se podle ní ještě nesrovnala */
  readonly newCrowns = new Set<string>();
  private parapets = new Map<number, GripEdge[]>();
  private floors = new Map<number, Floor[]>();
  private floorCells = new Map<string, Set<number>>();
  private roofFaces = new Map<number, RoofChunk[]>();
  private roofFaceCells = new Map<string, Set<number>>();
  private castleStairs?: StairProfile;
  private readonly castleStairTiles = new Map<string, StairRange>();
  private nusle?: NusleProfile;
  private readonly nusleTiles = new Map<string, NusleRange>();
  private grid = new Map<number, Seg[]>();
  private vehicleGrid = new GridIndex<VehicleObstacle>(CELL);
  private boatGrid = new Map<number, Seg[]>();
  private tileSegs = new Map<string, Seg[]>();
  private segCount = 0;
  /** stěny, které chodci a vozidla nemají (nad průchodem, zvednutá patra), ale kamera a dron jimi projít nesmějí */
  private sightGrid = new Map<number, Seg[]>();
  private sightSegs = new Map<string, Seg[]>();
  /**
   * Posluchači přidané kolize s obálkou nových stěn a obrysů (minX, minZ, maxX, maxZ). Kdo umístil něco podle
   * volného místa (dveře Places), ověří to znovu: sousední dlaždice, zahrádky i mobiliář přibývají později.
   */
  /** Další úsečky nebo vyvýšené plochy přibyly; `moving` = loď. */
  readonly onAdded: ((minX: number, minZ: number, maxX: number, maxZ: number, moving?: boolean) => void)[] = [];
  /** Vyvýšené silnice dlaždice (`roads.bin`) se změnily; volá se až po aktualizaci `raisedRoads`. */
  readonly onRaisedRoads: ((key: string) => void)[] = [];
  private footprints = new GridIndex<Footprint>(CELL);
  /** silnice a chodníky nad terénem, který se pod nimi láme (raisedRoads.ts) */
  private readonly raisedRoads = new RaisedRoads();
  private readonly footing = new FootingMap();
  private streetTerrain(x: number, z: number) {
    if (inPrubezna(x,z) || inStrakonicka(x,z)) return this.terrain.drawnHeightAt(x,z);
    return embankmentHeight(x, z, this.terrain.heightAt(x, z));
  }

  private height = (x: number, z: number) => this.terrain.heightAt(x, z);
  private passGrid = new Map<number, number[]>();
  /** cesty v úrovni terénu po dlaždicích a zdi vedle průchodů, které můžou otevřít */
  private groundWays = new Map<string, GroundTile>();
  private cutWalls = new Map<Seg, string>();
  private minX: number; private minZ: number; private nx: number;

  /**
   * passages: osy průchodů budovami (stěny, které protínají, mají otvor; podloubí ne, ta má `BuildingInfo.arcades`),
   * widths: šířky cest ve stejném pořadí, vozovka potřebuje širší otvor než pěší průchod
   * arcade: stejné pořadí; souběžné podloubí stěnu nevyřezává, křížení napříč ano
   */
  constructor(readonly terrain: Terrain, readonly bridges: Bridges, private passages: ArrayLike<number>[] = [], private widths: ArrayLike<number> = [], private arcade: ArrayLike<boolean> = []) {
    const b = terrain.bbox;
    // mřížka pokrývá i okolí Prahy (letiště ~12 km západně, viz src/geo/region.ts): ±25 km od počátku
    this.minX = Math.min(b.minX - 2000, -25000); this.minZ = Math.min(b.minZ - 2000, -25000);
    this.nx = Math.ceil((Math.max(b.maxX + 2000, 25000) - this.minX) / CELL) + 1;
    // úseky průchodů v mřížce (pro rychlé vyříznutí stěn při načtení dlaždice)
    passages.forEach((p, pi) => {
      for (let i = 0; i < p.length - 2; i += 2) this.forCells(p[i], p[i + 1], p[i + 2], p[i + 3], (k) => {
        let a = this.passGrid.get(k);
        if (!a) { a = []; this.passGrid.set(k, a); }
        if (a[a.length - 2] !== pi || a[a.length - 1] !== i) a.push(pi, i);
      });
    });
    for (const edge of bridges.parapets ?? []) this.forCells(edge.ax, edge.az, edge.bx, edge.bz, k => {
      const row = this.parapets.get(k);
      if (row) row.push(edge); else this.parapets.set(k, [edge]);
    });
    // stěny mostů (pilíře Karlova mostu na Kampě, schodiště na Kampu)
    for (const guard of bridges.deckGuards ?? []) this.addSeg(guard);
    for (const w of bridges.walls) this.addSeg({ ...w, id: -1 });
    for (const solid of bridges.solids ?? []) this.addSolidFootprint('bridges', solid.p, solid.bottom, solid.top);
    for (const w of bridges.navigationWalls ?? []) this.addSeg({ ...w, id: -1 }, this.boatGrid);
  }

  private cellAt(x: number, z: number): number {
    return Math.floor((z - this.minZ) / CELL) * this.nx + Math.floor((x - this.minX) / CELL);
  }

  private forCells(ax: number, az: number, bx: number, bz: number, fn: (k: number) => void): void {
    const x0 = Math.floor((Math.min(ax, bx) - this.minX) / CELL), x1 = Math.floor((Math.max(ax, bx) - this.minX) / CELL);
    const z0 = Math.floor((Math.min(az, bz) - this.minZ) / CELL), z1 = Math.floor((Math.max(az, bz) - this.minZ) / CELL);
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) fn(iz * this.nx + ix);
  }

  /** přidá stěny budov dlaždice; stěny protnuté průchodem (tunnel=building_passage) se vynechají */
  addTile(key: string, infos: BuildingInfo[], roads: readonly RoadRec[] = [], roofData?: Float32Array, roofIndex?: Int32Array, awaitsIprTops = false): void {
    this.removeTile(key);
    const segs: Seg[] = [];
    const cells = new Set<number>();
    const ground = groundTile(roads);
    this.groundWays.set(key, ground);
    this.reopenWalls(ground);
    const floor = (f: Floor) => {
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (let i = 0; i < f.p.length; i += 2) {
        x0 = Math.min(x0, f.p[i]); x1 = Math.max(x1, f.p[i]);
        z0 = Math.min(z0, f.p[i+1]); z1 = Math.max(z1, f.p[i+1]);
      }
      this.forCells(x0, z0, x1, z1, k => {
        cells.add(k);
        const list = this.floors.get(k);
        if (list) list.push(f); else this.floors.set(k, [f]);
      });
    };
    this.floorCells.set(key, cells);
    const roofCells = new Set<number>();
    if (roofData) {
      const index = roofIndex ?? buildRoofIndex(roofData, roofGrid(this.terrain.bbox));
      for (let at = 0; at + 1 < index.length;) {
        const cell = index[at++], count = index[at++];
        const chunk = { key, data: roofData, indices: index, start: at, end: at + count };
        at += count;
        roofCells.add(cell);
        const list = this.roofFaces.get(cell);
        if (list) list.push(chunk); else this.roofFaces.set(cell, [chunk]);
      }
    }
    this.roofFaceCells.set(key, roofCells);
    infos.forEach((info) => {
      if (isHiddenBuilding(info.rec)) return;
      const push = (s: Seg) => { segs.push(s); this.addSeg(s); };
      const columns = (list: readonly { p: ArrayLike<number>; base: number; top: number }[]) => {
        for (const { p, base, top } of list) {
          const rec = { id: info.rec.id, p: Float32Array.from(p), h: top - base };
          this.footprints.add(key, { info: { rec, base, top }, bottom: base }, ...bboxOf(rec.p));
          for (let i = 0; i < p.length; i += 2) {
            const j = (i + 2) % p.length;
            push({ ax: p[i], az: p[i + 1], bx: p[j], bz: p[j + 1], base, top, id: -1 });
          }
        }
      };
      if (isVinohradyTheatre(info.rec.id)) {
        columns(theatreWalls(info.rec.id, info.base));
        return;
      }
      if (isFlorencMuseum(info.rec.id)) {
        columns(museumWalls(info.rec.id, info.base));
        museumFront(info.rec.id,push);
        return;
      }
      if (info.rec.id === ANTONIN_NAVE) {
        columns(cheeks.map(({ l, r, face, top }) => ({
          p: portalRect(l,r,0,face), base: info.base, top: info.base+top,
        })));
        for (const { face, y } of steps) {
          floor({ key, p: portalRect(-halfStep,halfStep,0,face), y: info.base+y, stair: true });
        }
        columns(pillars.map(s => ({
          p: portalRect(s-halfPillar,s+halfPillar,porch-halfPillar,porch+halfPillar),
          base: info.base+antoninLanding, top: info.base+5.7,
        })));
      }
      if (isAntonin(info.rec.id)) {
        columns([antoninBody(info.rec.id,info.base,push)]);
        return;
      }
      // Zachovat členění přízemí z passagePlanner i při pozdním načtení střechy IPR.
      if (info.rec.id === KORUNA) {
        columns(korunaDrum(info.base));
        info = { ...info, collisionTop: info.base + KORUNA_EAVE };
      } else if (info.rec.id === WIEHL) {
        wiehlGables(info.rec.p,WIEHL_EAVE,push);
        info = { ...info, collisionTop: WIEHL_EAVE };
      }
      if (info.rec.id === BURGRAVE_WALL) {
        columns(burgraveSolids);
        for (const { p, y } of burgraveSteps) {
          floor({ key, p, y, stair: true });
          // Z boku nelze vstoupit do kamene pod úrovní stupně.
          for (const [a,b] of [[0,6],[2,4]]) push({ ax: p[a], az: p[a+1], bx: p[b], bz: p[b+1], base: 57, top: y, id: -1 });
        }
      }
      if (isPetrinChurch(info.rec.id)) {
        columns(petrinSolids(info.rec.id, info.base));
        if (info.rec.id === PETRIN_CHURCH) {
          floor({ key, p: petrinThreshold(), y: info.base+threshold[5], stair: true });
        }
        return;
      }
      if (tollhousePart(info.rec.id)) {
        const {l,r,b,eave} = tollWing(info.rec.id);
        columns([{p:tollRect(l,r,b,0),base:-2.5,top:eave}]);
        if (info.rec.id === tollhouse) {
          const {l,r,b,f,y}=southWall, p=tollRect(l,r,b,f);
          columns([{p,base:-2,top:y}]);
          columns([{p:tollRect(southRail.l,southRail.r,southRail.b,southRail.f),base:y,top:southRail.y}]);
          floor({key,p,y,stair:true});
        }
        if (info.rec.id === shed) {
          columns([{p:tollRect(13,20.6,landing.b-.28,landing.b),base:-1,top:2.58}]);
          for (const t of [landing,...quaySteps]) {
            floor({key,p:tollRect(t.l-.005,t.r+.005,t.b-.005,t.f+.005),y:t.y,stair:true});
          }
        }
        return;
      }
      if (info.rec.id === LETNA_CHATEAU) {
        // Obrys OSM uzavírá lodžii. Zde jsou pevné jen zadní trakt, boční křídla a sloupy.
        const base = info.base;
        const wall = (l: number, r: number, back: number, front: number, low: number, high: number) =>
          ({ p: letnaRect(l,r,back,front), base: base+low, top: base+high });
        columns([
          wall(-11.65,-2.55,-6.87,6.17,-1,10.43), wall(-2.55,13.2,-6.18,2.1,-1,10.43),
          wall(8.82,13.47,1.9,6.65,-1,15.59), { p: letnaBayRing(), base: base-1, top: base+10.43 },
          wall(-2.55,8.82,2.1,5.51,-1,3.55),
          ...[-2.27,1.33,4.93,8.53].map(x => wall(x-.24,x+.24,4.94,5.42,3.55,7.49)),
          wall(1.33,4.93,5.5,8.25,-1,3.55),
          ...letnaSteps.map(({ x, next, y }) => wall(x,next,8.03,8.3,-1,y+.91)),
          wall(-2.55,1.33,5.27,5.51,3.55,4.47), wall(4.93,8.82,5.27,5.51,3.55,4.47),
        ]);
        floor({ key, y: base+3.55, p: letnaRect(-2.55,8.82,2.1,5.51) });
        // Centimetr přesahu kryje zaokrouhlení na rozhraní stupňů a podesty.
        floor({ key, y: base+3.55, p: letnaRect(1.32,4.94,5.5,8.25), stair: true });
        for (const { x, next, y, sign } of letnaSteps) {
          floor({ key, y: base+y, p: letnaRect(x-sign*.01,next,5.51,8.25), stair: true });
        }
        return;
      }
      // Ústav šlechtičen nese i zeď na protější straně Jiřské.
      if (info.rec.id === 28649) columns(gardenWall.map(blockSolid));
      // balkon na III. nádvoří Hradu: OSM ho má jako plné budovy, prochází se pod ním
      const balcony = castleBalconySolids(info.rec.id);
      if (balcony) {
        if (balcony.deck) floor({ key, ...balcony.deck });
        columns(balcony.posts);
        return;
      }
      if (isOpenCanopy(info.rec)) {
        if (info.canopyPosts === null) return;
        const eave = info.collisionTop ?? info.top;
        floor({ key, y: eave, p: info.rec.p, holes: info.rec.holes, underside: eave - canopySlab(info.rec.p) });
        const support = (x: number, z: number) =>
          (inPrubezna(x, z) ? this.bridges.prubezna?.floorAt(x, z) : null) ?? this.height(x, z);
        columns(canopyColumns(info.rec, eave, support, info.canopyPosts ?? canopyPosts(info.rec, roads)));
        return;
      }
      if (info.rec.id === GATE_BLOCK) return;
      const bottom = buildingBottom(info, this.height);
      const morzin = info.rec.id === MORZIN;
      if (!morzin && info.flatTop) floor({ key, y: info.top, p: info.rec.p, holes: info.rec.holes,
        underside: bottom });
      for (const strip of morzin ? [] : info.ledges ?? []) {
        const { p, y } = strip;
        floor({ key, ...strip, lip: { ax: p[4], az: p[5], bx: p[6], bz: p[7], base: y-0.42, top: y, id: info.rec.id } });
      }
      if (info.rec.h < 2.2 && !isCityWall(info.rec)) return;
      const footprint: Footprint = morzin ? { info, bottom, topAt: morzinBodyTop } : { info, bottom };
      this.footprints.add(key, footprint, ...bboxOf(info.rec.p));
      // Nad ulicí nevkládat další úsečky do mřížky pro pohyb, ale ve výšce patra obrys platí.
      if ((info.rec.minH ?? 0) > 2.5) {
        for (const r of [info.rec.p, ...(info.rec.holes ?? [])]) for (let i = 0; i < r.length; i += 2) {
          const j = (i + 2) % r.length;
          this.addSight(key, { ax: r[i], az: r[i + 1], bx: r[j], bz: r[j + 1], base: bottom, top: info.collisionTop ?? info.top, id: info.rec.id });
        }
        return;
      }
      if (info.arcades?.length) {
        const fitted = { rec: info.rec, base: info.base, top: info.collisionTop ?? info.top, streetHeight: (x: number, z: number) => this.height(x, z), arcades: info.arcades };
        fitBuildingArcades(fitted);
        info.arcades = fitted.arcades;
      }
      const spans = info.arcades ?? [];
      const open = spans.length ? arcadeOpenings(info.rec.p, spans) : null;
      if (open) footprint.halls = [...open.walls.flatMap((w) => (w.links ?? []).map(linkTop)),
        ...spans.flatMap((s) => [...s.halls?.start?.tops ?? [], ...s.halls?.end?.tops ?? []])];
      if (isCityWall(info.rec)) {
        // hradební zeď: líce po úsecích podle terénu s otvory pro pěšiny; `inside` ji počítá z obrysu, ne z parity úseček
        const { p, h } = info.rec, height = this.height;
        const open = wallOpenings(p, h, height, this.passages);
        for (const w of wallSegments(p, h, height, open)) push({ ...w, id: -1 });
        floor({ key, y: info.top, p, wallHeight: h });
        footprint.wall = open;
        return;
      }
      // průchody Hradem mají otvory podle geometrie (castlePassages.ts), ne podle osy z OSM
      const axes = castleHallAxes(info.rec.id);
      if (axes.length) footprint.cuts = new Map(axes.map((a) => [a.line, a.half]));
      [info.rec.p, ...(info.rec.holes ?? [])].forEach((r, ri) => {
        const n = r.length / 2;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          const ax = r[i * 2], az = r[i * 2 + 1], bx = r[j * 2], bz = r[j * 2 + 1];
          // podloubí: otevřené úseky stěny začínají nad přízemím (pod nimi se prochází)
          const portal = info.passage?.opens[ri][i];
          const holes = ri === 0 ? open?.spans.get(i) : undefined;
          const len = Math.hypot(bx - ax, bz - az) || 1;
          let pieces: [number, number, boolean][] = [];
          if (portal) pieces.push(...wallPieces(len, portal));
          else if (holes) {
            let s0 = 0;
            for (const [o0, o1] of holes) { if (o0 > s0) pieces.push([s0, o0, false]); pieces.push([Math.max(o0, s0), o1, true]); s0 = Math.max(s0, o1); }
            if (s0 < len) pieces.push([s0, len, false]);
            const spanLift = info.arcades?.find((a) => a.edge === i);
            if (spanLift && arcadeSink(info.rec.p, spanLift, info.base, (x, z) => this.height(x, z)) > ARCADE_SINK) {
              const cuts = arcadeBayBounds(spanLift.t1 - spanLift.t0).map((u) => spanLift.t0 + u);
              const split: typeof pieces = [];
              for (const piece of pieces) {
                if (!piece[2]) { split.push(piece); continue; }
                let a = piece[0];
                for (const cut of cuts) if (cut > a + 1e-3 && cut < piece[1] - 1e-3) { split.push([a, cut, true]); a = cut; }
                split.push([a, piece[1], true]);
              }
              pieces.length = 0;
              pieces.push(...split);
            }
          } else pieces.push([0, len, false]);
          const morzinFront = morzin && isMorzinFront(ri, i);
          const profile = morzin ? morzinWallProfile(morzinFront, ax, az, bx, bz) : undefined;
          if (profile?.cuts.length) pieces = pieces.flatMap(([s0, s1, raised]) => {
            const stops = [s0, ...profile.cuts.map(t => t * len).filter(s => s0 < s && s < s1), s1];
            return stops.slice(1).map((end, k): [number, number, boolean] => [stops[k], end, raised]);
          });
          for (const [s0, s1, raised] of pieces) {
            if (s1 - s0 < 1e-3) continue;
            const f0 = s0 / len, f1 = s1 / len;
            const span = info.arcades?.find((a) => a.edge === i) ?? { edge: i, t0: 0, t1: len, depth: 0 };
            const floor = raised && !portal ? arcadeFloorAt(info.rec.p, span, (s0 + s1) / 2 - span.t0, info.base, (x, z) => this.height(x, z)) : info.base;
            const s: Seg = { ax: ax + (bx - ax) * f0, az: az + (bz - az) * f0, bx: ax + (bx - ax) * f1, bz: az + (bz - az) * f1, base: raised ? floor + ARCADE_H : bottom, top: info.collisionTop ?? info.top, id: info.rec.id };
            if (profile) {
              const mid = (f0 + f1) / 2;
              s.top = profile.top(morzinFront ? mid : f0);
              s.topB = profile.top(morzinFront ? mid : f1);
              if (s.top !== s.topB) s.slopedGuard = true;
            }
            if (info.rec.id === KORUNA && !ri && i >= 17 && i < 24) s.top += squareRise;
            if (awaitsIprTops) s.roofBuilding = info;
            if (info.passage) {
              // inside řeší celý půdorys bez parity úseček, protože se stěny změnily.
              s.id = -1;
              if (raised && portal) {
                s.base = this.terrain.heightAt(s.ax, s.az) + PASSAGE_H;
                s.endBase = this.terrain.heightAt(s.bx, s.bz) + PASSAGE_H;
              }
            } else if (axes.length) {
              for (const part of hallPieces(s, axes)) push(part);
              continue;
            } else if (!info.rec.minH && this.crossesPassage(s, footprint)) {
              // průchod je volný jen do své výšky a šířky; zeď vedle něj a nad ním zastaví postavu, vozidlo i kameru
              push({ ...s, base: Math.max(s.base, this.terrain.heightAt(s.ax, s.az) + PASSAGE_H), endBase: Math.max(s.base, this.terrain.heightAt(s.bx, s.bz) + PASSAGE_H) });
              for (const part of this.cutByPassages(s, 0.05, [...this.groundWays.values()])) {
                push(part);
                this.cutWalls.set(part, key);
              }
              continue;
            }
            push(s);
          }
        }
      });
      for (const { a, b, ay, by } of info.passage?.walls ?? [])
        push({ ax: a[0], az: a[1], bx: b[0], bz: b[1], base: bottom, top: Math.max(ay, by), id: -1 });
      for (const [ax, az, bx, bz, floor] of castleHallWalls(info.rec.id)) push({ ax, az, bx, bz, base: bottom, top: floor + PASSAGE_H, id: -1 });
      for (const [ax, az, bx, bz, base, top] of castleGateSlab(info.rec.id)) push({ ax, az, bx, bz, base, top, id: -1 });
      // pilíře a zadní a příčné stěny chodby podloubí
      spans.forEach((sp, k) => {
        const { piers, walls } = arcadeSegments(info.rec.p, sp, open!.walls[k]);
        const heightAt = (x: number, z: number) => this.height(x, z);
        const along = (x: number, z: number) => {
          const i = sp.edge * 2, j = (i + 2) % info.rec.p.length;
          const dx = info.rec.p[j] - info.rec.p[i], dz = info.rec.p[j + 1] - info.rec.p[i + 1], len = Math.hypot(dx, dz) || 1;
          return ((x - info.rec.p[i]) * dx + (z - info.rec.p[i + 1]) * dz) / len - sp.t0;
        };
        for (const [ax, az, bx, bz] of piers) {
          const floor = arcadeFloorAt(info.rec.p, sp, along((ax + bx) / 2, (az + bz) / 2), info.base, heightAt);
          push({ ax, az, bx, bz, base: bottom, top: floor + ARCADE_H, id: -1 });
        }
        for (const [ax, az, bx, bz] of walls) {
          const floor = arcadeFloorAt(info.rec.p, sp, along((ax + bx) / 2, (az + bz) / 2), info.base, heightAt);
          for (const s of this.cutByPassages({ ax, az, bx, bz, base: bottom, top: floor + ARCADE_H, id: info.rec.id })) push(s);
        }
      });
    });
    if ((key === '-2,-1' || key === '-2,-2') && roads.some(r => r.id === 166153063)) {
      for (const {ax,az,bx,bz,ay,by} of strakaFence(key === '-2,-2', this.height)) {
        const seg = {ax,az,bx,bz,base:Math.min(ay,by)-.45,top:ay+strakaFenceHeight,topB:by+strakaFenceHeight,id:-1};
        segs.push(seg);
        this.addSeg(seg);
      }
    }
    const castle = roads.find(r => r.id === CASTLE_STAIR_WAY && r.t === 'steps' && !r.bridge && !r.tunnel);
    const part = castle && castlePath.tileSpan(castle.p);
    if (part) {
      this.castleStairs ??= buildCastleStairs(this.height);
      this.castleStairTiles.set(key, part);
      for (const wall of castleWalls(this.castleStairs, part)) {
        const seg = { ...wall, id: -1 };
        segs.push(seg);
        this.addSeg(seg);
      }
    }
    const stairs = roads.find(r => r.id === NUSLE_STAIR_WAY && r.t === 'steps' && !r.bridge && !r.tunnel);
    const range = stairs && nusleTileSpan(stairs.p);
    if (range) {
      this.nusle ??= buildNusleStairs((x, z) => this.terrain.heightAt(x, z));
      this.nusleTiles.set(key, range);
      for (const rail of nusleRailSegments(this.nusle, range)) {
        const seg = { ...rail, id: -1 };
        segs.push(seg);
        this.addSeg(seg);
      }
    }
    this.tileSegs.set(key, segs);
    this.notifyAdded(segs, infos);
  }

  /** Horní meze stěn a obrysů. Opěrné plochy střech se za pohybu nemění. */
  updateIprTops(key: string, infos: BuildingInfo[], tops: Float32Array, protectedAreas: readonly { x: number; z: number; radius: number }[]): boolean {
    const segs = this.tileSegs.get(key);
    if (!segs) return false; // první posluchač dlaždice ještě nenastavil kolize
    const changes = new Map<BuildingInfo, number>();
    for (let i = 0; i < tops.length; i += 2) {
      const info = infos[tops[i]], top = tops[i + 1];
      if (!info || !Number.isFinite(top) || top <= (info.collisionTop ?? info.top)) continue;
      const [x0, z0, x1, z1] = bboxOf(info.rec.p);
      // Neuzavírej nově prostor nad starou horní hranou, dokud do obrysu sahá hráč, dron nebo řízené vozidlo.
      if (protectedAreas.some(({ x, z, radius }) =>
        x >= x0 - radius && x <= x1 + radius && z >= z0 - radius && z <= z1 + radius)) return false;
      changes.set(info, top);
    }
    for (const seg of segs) {
      const info = seg.roofBuilding;
      const top = info && changes.get(info);
      if (top === undefined || !info) continue;
      seg.top += top - (info.collisionTop ?? info.top);
      seg.shape = new SegShape(seg);
    }
    for (const [info, top] of changes) info.collisionTop = top;
    if (changes.size) this.notifyAdded([], [...changes.keys()]);
    return true;
  }

  /** Vyměnit jen výplně nad okapem, až když renderer přijal danou LOD0. */
  syncWiehl(key: string, near?: (import('./buildingGeometry').GeoArrays | null)[] | null): void {
    const joins = near?.find(g => g?.wiehlJoins)?.wiehlJoins;
    if (!joins || !this.tileSegs.has(key)) return;
    const segs: Seg[] = [];
    wiehlFills(joins, WIEHL_EAVE, s => segs.push(s));
    if (segs.length) this.addSegs('wiehl:'+key, segs);
    else if (this.tileSegs.has('wiehl:'+key)) this.removeTile('wiehl:'+key);
  }

  /** další úsečky pod vlastním klíčem (mobiliář dlaždice); odstraní je removeTile(key) */
  /** `moving` = překážka, která se posouvá snímek po snímku (loď): kdo hlídá jen stálé překážky, ji přeskočí */
  addSegs(key: string, segs: Seg[], moving = false): void {
    this.removeTile(key);
    for (const s of segs) this.addSeg(s);
    this.tileSegs.set(key, segs);
    this.notifyAdded(segs, [], moving);
  }

  /** Vrátí `addSegs`, po kterém selhalo zveřejnění: úseky zmizí a posluchači dostanou jejich obdélník znovu. */
  retractSegs(key: string): void {
    const segs = this.tileSegs.get(key);
    if (!segs) return;
    this.removeTile(key);
    // kdo při přidání spadl, může spadnout znovu; dál letí původní výjimka
    try { this.notifyAdded(segs); } catch { /* viz výše */ }
  }

  /** Přepočítá jen výšku úseků, jejich půdorys i buňky mřížky zůstávají stejné. */
  refreshSegHeights(segs: readonly Seg[]): void {
    for (const s of segs) if (s.shape) s.shape = new SegShape(s);
    this.notifyAdded(segs);
  }

  /**
   * Kam se staví předmět na ulici: zem, nebo plocha silnice či chodníku nad ní, i když předmět stojí těsně za jejím okrajem.
   * Koruna opěrné zídky vedle předmětu se nepočítá: stojí u její paty.
   */
  standAt(x: number, z: number): number {
    let y = Math.max(this.streetTerrain(x,z), this.raisedRoads.at(x, z));
    for (let k = 0; k < 4 && this.raisedRoads.at(x, z) === -Infinity; k++) y = Math.max(y, this.raisedRoads.at(x + EDGE_PROBE[k][0], z + EDGE_PROBE[k][1], Infinity, false));
    // Nájezd Karlova mostu leží až 3,6 m nad terénem; obecná mostovka by zvedla i mobiliář pod vysokými oblouky.
    const deck = this.bridges.charlesApproachDeckAt?.(x, z);
    if (deck != null && deck > y) y = deck;
    else for (let k = 0; k < 4; k++) {
      const near = this.bridges.charlesApproachDeckAt?.(x + EDGE_PROBE[k][0], z + EDGE_PROBE[k][1]);
      if (near != null && near > y) y = near;
    }
    // Nad vyříznutým terénem stojí mobiliář na koruně, stejně jako po ní chodí postavy.
    if (this.sunkenCrown?.(x, z) && this.terrain.quayAt(x, z) < 0 && y === this.streetTerrain(x, z)) {
      // koruna smí být i nad neviditelným terénem, jinak by do ní paty byly zapuštěné
      const crown = this.crownAt?.(x, z, Infinity);
      if (crown !== undefined) return crown;
    }
    return y;
  }

  /**
   * Ulice nebo terén přímo v bodě, bez mostovek, na které tazatel ve výšce `hint` dosáhne (stejný dosah jako `groundAt`).
   * Na rozdíl od `standAt` se nedívá vedle, chodce tak nezvedne sousední chodník.
   */
  drawnStreetAt(x: number, z: number, hint: number): number {
    return Math.max(this.streetTerrain(x, z), this.raisedRoads.at(x, z, hint));
  }

  /** dlaždice, jejichž vyvýšené plochy ještě patří pásům před úpravou: nakreslená ulice tam z kolizí nejde číst */
  private readonly staleRaised = new Map<string, { minX: number; minZ: number; maxX: number; maxZ: number }>();

  holdRaised(key: string, rect: { minX: number; minZ: number; maxX: number; maxZ: number } | null): void {
    if (rect) this.staleRaised.set(key, rect);
    else this.staleRaised.delete(key);
  }

  raisedStale(x: number, z: number): boolean {
    for (const r of this.staleRaised.values()) if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) return true;
    return false;
  }

  /** o kolik nad zemí stojí ulice v bodě nebo těsně vedle něj (0 = leží na zemi) */
  streetAbove(x: number, z: number): number { return this.standAt(x, z) - this.terrain.heightAt(x, z); }

  /** výška nejvyšší plochy v bodě, i s mostovkou */
  topAt(x: number, z: number): number { return this.groundAt(x, z, 1e9).y; }

  /** Plochy silnic dlaždice; při obnově sítě přijdou až po ní. Kdo si výšky země ukládá, dostane zprávu přes `onAdded`. */
  setRaisedRoads(key: string, raised: RaisedFaces | null | undefined, rect: { minX: number; minZ: number; maxX: number; maxZ: number }): void {
    const had = this.raisedRoads.remove(key);
    if (raised) this.raisedRoads.add(key, raised);
    if (had || raised) {
      for (const cb of this.onAdded) cb(rect.minX, rect.minZ, rect.maxX, rect.maxZ);
      for (const cb of this.onRaisedRoads) cb(key);
    }
  }

  /** Výška vyvýšené vozovky (bez mostovek, korun opěrných zídek, chodeb, kolejí a sousedních korun nábřeží). */
  raisedRoadAt(x: number, z: number, hint: number): number { return this.raisedRoads.at(x, z, hint, false); }

  /** opěrné zídky ulic pod svahem (roads/bankWall.ts) */
  setBanks(key: string, banks?: ArrayLike<number>): void {
    if (!banks?.length) { if (this.tileSegs.has(`banks:${key}`)) this.removeTile(`banks:${key}`); return; }
    this.addSegs(`banks:${key}`, Array.from({ length: banks.length / 7 }, (_, k): Seg => { const b = (i: number) => banks[k * 7 + i]; return { ax: b(0), az: b(1), bx: b(2), bz: b(3), base: b(4), top: b(5), topB: b(6), id: 0 }; }));
  }

  setFooting(key: string, footing?: Footing): void { this.footing.set(key, footing); }

  /**
   * O kolik výš než `y` z `groundAt` leží nakreslený povrch, na kterém má postava stát. Na mostě, schodech a střeše 0:
   * tam `groundAt` vrací přímo kreslenou plochu.
   */
  footLift(x: number, z: number, y: number): number {
    const lift = this.footing.at(x, z);
    return lift && (Math.abs(this.terrain.heightAt(x, z) - y) < 0.01 || Math.abs(this.raisedRoads.at(x, z, y) - y) < 0.01) ? lift : 0;
  }

  /** Výška podrážek postavy, která tu stojí nebo jde. Auta a kola počítají dál s `groundAt`. */
  feetAt(x: number, z: number, yHint = Infinity): number {
    const { y, water, bridge } = this.groundAt(x, z, yHint);
    return water || bridge ? y : y + this.footLift(x, z, y);
  }

  /** Add thin posts and tree trunks to the vehicle-only collision layer. */
  addVehicleObstacles(key: string, obstacles: readonly VehicleObstacle[]): void {
    this.vehicleGrid.removeChunk(key);
    for (const obstacle of obstacles) this.vehicleGrid.add(key, obstacle,
      obstacle.x - obstacle.radius, obstacle.z - obstacle.radius,
      obstacle.x + obstacle.radius, obstacle.z + obstacle.radius);
  }

  removeVehicleObstacles(key: string): void { this.vehicleGrid.removeChunk(key); }

  /** Query wall/furniture segments intersecting a broad-phase square around a vehicle. */
  vehicleSegmentsNear(x: number, z: number, radius: number, y: number, height: number): Seg[] {
    const found = new Set<Seg>();
    this.forCells(x - radius, z - radius, x + radius, z + radius, k => {
      for (const s of this.grid.get(k) ?? []) {
        if (y + height > Math.min(s.base, s.endBase ?? s.base) && y < Math.max(s.top, s.topB ?? s.top)) found.add(s);
      }
    });
    return [...found];
  }

  /** Nearby narrow obstacles for vehicle physics only (never used by pedestrians or their route graph). */
  vehicleObstaclesNear(x: number, z: number, radius: number, y: number, height: number): VehicleObstacle[] {
    return this.vehicleGrid.query(x, z, radius).filter(o => y + height > o.base && y < o.top);
  }

  private notifyAdded(segs: readonly Seg[], infos: readonly BuildingInfo[] = [], moving = false): void {
    if (!this.onAdded.length) return;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const s of segs) {
      x0 = Math.min(x0, s.ax, s.bx); x1 = Math.max(x1, s.ax, s.bx);
      z0 = Math.min(z0, s.az, s.bz); z1 = Math.max(z1, s.az, s.bz);
    }
    for (const { rec: { p } } of infos) for (let i = 0; i < p.length; i += 2) {
      if (p[i] < x0) x0 = p[i]; if (p[i] > x1) x1 = p[i];
      if (p[i + 1] < z0) z0 = p[i + 1]; if (p[i + 1] > z1) z1 = p[i + 1];
    }
    if (x0 > x1) return;
    for (const cb of this.onAdded) cb(x0, z0, x1, z1, moving);
  }

  private dropSegs(grid: Map<number, Seg[]>, segs: readonly Seg[]): void {
    const set = new Set(segs), cells = new Set<number>();
    for (const s of segs) this.forCells(s.ax, s.az, s.bx, s.bz, (k) => cells.add(k));
    for (const k of cells) {
      const arr = grid.get(k);
      if (!arr) continue;
      const left = arr.filter((s) => !set.has(s));
      if (left.length) grid.set(k, left); else grid.delete(k);
    }
  }

  removeTile(key: string): void {
    if (this.tileSegs.has('wiehl:'+key)) this.removeTile('wiehl:'+key);
    this.raisedRoads.remove(key);
    this.footing.remove(key);
    this.groundWays.delete(key);
    for (const [wall, k] of this.cutWalls) if (k === key) this.cutWalls.delete(wall);
    const segs = this.tileSegs.get(key);
    if (!segs) return;
    this.dropSegs(this.grid, segs);
    this.dropSegs(this.sightGrid, this.sightSegs.get(key) ?? []);
    this.tileSegs.delete(key);
    this.sightSegs.delete(key);
    for (const k of this.floorCells.get(key) ?? []) {
      const rest = this.floors.get(k)!.filter(f => f.key !== key);
      if (rest.length) this.floors.set(k, rest); else this.floors.delete(k);
    }
    this.floorCells.delete(key);
    for (const k of this.roofFaceCells.get(key) ?? []) {
      const rest = this.roofFaces.get(k)!.filter(face => face.key !== key);
      if (rest.length) this.roofFaces.set(k, rest); else this.roofFaces.delete(k);
    }
    this.roofFaceCells.delete(key);
    this.castleStairTiles.delete(key);
    this.nusleTiles.delete(key);
    this.footprints.removeChunk(key);
  }

  /** poloviční šířka volného pruhu kolem osy průchodu, nejméně 1,6 m */
  private passHalf(k: number): number { return Math.max(CUT_HALF, (this.widths[k] ?? 0) / 2); }

  /** stěna přerušená průchody, které ji protínají; u šikmého průchodu je mezera v ní delší, aby byl volný celý pruh */
  private cutByPassages(s: Seg, slack = 0, tiles: readonly GroundTile[] = []): Seg[] {
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
    if (len < 1e-3) return [];
    const cuts: [number, number][] = [];
    const cut = (p: ArrayLike<number>, i: number, w: number, arcade = false) => {
      const t = segParam(s.ax, s.az, s.bx, s.bz, p[i], p[i + 1], p[i + 2], p[i + 3], slack);
      if (t === null) return;
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], sin = Math.abs((s.bx - s.ax) * dz - (s.bz - s.az) * dx) / (len * Math.hypot(dx, dz) || 1);
      if (arcade && sin < ARCADE_CROSS_SIN) return;
      const half = w / Math.max(0.35, sin);
      cuts.push([t * len - half, t * len + half]);
    };
    this.forCells(s.ax, s.az, s.bx, s.bz, (k) => {
      const a = this.passGrid.get(k);
      if (a) for (let q = 0; q < a.length; q += 2) cut(this.passages[a[q]], a[q + 1], this.passHalf(a[q]), !!this.arcade[a[q]]);
    });
    // i cesta bez značky průchodu, která vede toutéž stěnou, zůstane volná
    for (const tile of tiles) if (nearWay(tile, s)) for (const way of tile.ways) if (nearWay(way, s)) for (let i = 0; i + 3 < way.p.length; i += 2) cut(way.p, i, Math.max(1, way.w / 2));
    if (!cuts.length) return [s];
    cuts.sort((x, y) => x[0] - y[0]);
    const out: Seg[] = [];
    let u0 = 0;
    const piece = (a: number, b: number) => {
      if (b - a < 0.05) return;
      const f0 = a / len, f1 = b / len;
      out.push({ ...s, ax: s.ax + (s.bx - s.ax) * f0, az: s.az + (s.bz - s.az) * f0, bx: s.ax + (s.bx - s.ax) * f1, bz: s.az + (s.bz - s.az) * f1 });
    };
    for (const [a, b] of cuts) { piece(u0, Math.min(a, len)); u0 = Math.max(u0, b); }
    piece(u0, len);
    return out;
  }

  /** Dům a cesta skrz něj můžou ležet v různých dlaždicích: později načtená cesta otevře už postavenou zeď. */
  private reopenWalls(tile: GroundTile): void {
    for (const [wall, key] of [...this.cutWalls]) {
      if (!nearWay(tile, wall) || !tile.ways.some((way) => nearWay(way, wall))) continue;
      const parts = this.cutByPassages(wall, 0.05, [tile]), list = this.tileSegs.get(key);
      if (!list || (parts.length === 1 && parts[0] === wall)) continue;
      this.dropSegs(this.grid, [wall]);
      this.cutWalls.delete(wall);
      list.splice(list.indexOf(wall), 1, ...parts);
      for (const part of parts) { this.addSeg(part); this.cutWalls.set(part, key); }
      // zeď patří jiné dlaždici, oblast té nové ji nemusí obsáhnout
      this.notifyAdded([wall]);
    }
  }

  private addSight(key: string, s: Seg): void {
    this.addSeg(s, this.sightGrid);
    const segs = this.sightSegs.get(key);
    if (segs) segs.push(s); else this.sightSegs.set(key, [s]);
  }

  private crossesPassage(s: Seg, footprint: Footprint): boolean {
    let hit = false;
    this.forCells(s.ax, s.az, s.bx, s.bz, (k) => {
      const a = this.passGrid.get(k);
      if (!a) return;
      for (let q = 0; q < a.length; q += 2) {
        const p = this.passages[a[q]], i = a[q + 1];
        if (segIntersect(p[i], p[i + 1], p[i + 2], p[i + 3], s.ax, s.az, s.bx, s.bz)) {
          if (this.arcade[a[q]]) {
            const len = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1, dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1];
            const sin = Math.abs((s.bx - s.ax) * dz - (s.bz - s.az) * dx) / (len * Math.hypot(dx, dz) || 1);
            if (sin < ARCADE_CROSS_SIN) continue;
          }
          (footprint.cuts ??= new Map()).set(p, this.passHalf(a[q]));
          hit = true;
        }
      }
    });
    return hit;
  }

  addNavigationObstacle(seg: Seg): void {
    this.addSeg(seg, this.boatGrid);
  }

  /** Přidá uzavřený neprůchozí půdorys vlastní památky (např. podezdívky), aby loadedSpot a inside nepustily hráče dovnitř. */
  addSolidFootprint(key: string, p: ArrayLike<number>, bottom: number, top: number): void {
    const rec = { id: -1, p: Float32Array.from(p), h: top - bottom };
    this.footprints.add(key, { info: { rec, base: bottom, top }, bottom }, ...bboxOf(rec.p));
  }

  /** uzavřené dvory: chodit se v nich dá, ale nevede z nich cesta ven, proto nejsou cílem přemístění */
  private sealed: ArrayLike<number>[] = [];
  addSealed(ring: ArrayLike<number>): void { this.sealed.push(ring); }

  /** značka stavu kolizí: `resolve(…, until)` pak nevidí stěny přidané později */
  mark(): number { return this.segCount; }

  addSeg(s: Seg, grid = this.grid): void {
    s.order ??= ++this.segCount;
    s.shape = new SegShape(s);
    this.forCells(s.ax, s.az, s.bx, s.bz, (k) => {
      let arr = grid.get(k);
      if (!arr) { arr = []; grid.set(k, arr); }
      arr.push(s);
    });
  }

  /** stěny v okolí bodu (statické kolidery pro fyziku objektů); každá úsečka nejvýš jednou */
  segmentsNear(x: number, z: number, r: number, out: Seg[] = []): Seg[] {
    const mark = ++segQuery;
    const ix0 = Math.floor((x - r - this.minX) / CELL), ix1 = Math.floor((x + r - this.minX) / CELL);
    const iz0 = Math.floor((z - r - this.minZ) / CELL), iz1 = Math.floor((z + r - this.minZ) / CELL);
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      const arr = this.grid.get(iz * this.nx + ix);
      if (arr) for (const s of arr) if (s.seen !== mark) { s.seen = mark; out.push(s); }
    }
    return out;
  }

  /** Omezí výstup chodidel při nárazu hlavy do spodku desky. Shora zůstává deskou opory. */
  limitAscent(x: number, z: number, from: number, to: number): number {
    const floors = this.floors.get(this.cellAt(x, z));
    if (floors) for (const f of floors) {
      if (f.underside === undefined || f.underside <= from || f.underside >= to + 1.8) continue;
      if (pointInRing(x, z, f.p) && !f.holes?.some(h => pointInRing(x, z, h)))
        to = Math.max(from, f.underside - 1.8);
    }
    if (this.nearRail(x, z)) for (const at of this.railDecks) {
      const soffit = at(x, z)?.soffit;
      if (soffit !== undefined && soffit > from && soffit < to + 1.8) to = Math.max(from, soffit - 1.8);
    }
    return to;
  }

  /** Hrany jen pro úchop doplní běžné kolizní úseky, ale nepřekážejí chodcům ani vozidlům. */
  gripSegmentsNear(x: number, z: number, r: number): GripEdge[] {
    const out = this.segmentsNear(x, z, r).filter(s => !s.noGrip);
    const extra = new Set<GripEdge>();
    this.forCells(x-r, z-r, x+r, z+r, k => {
      for (const e of this.parapets.get(k) ?? []) extra.add(e);
      for (const f of this.floors.get(k) ?? []) if (f.lip) extra.add(f.lip);
    });
    for (const e of extra) out.push(e);
    return out;
  }

  /** Krátký paprsek vpřed jen při stisku akce. První překážku nelze přeskočit výběrem vzdálenější. */
  climbTarget(x: number, z: number, y: number, heading: number, maxRise = 1.2, held?: { seg: GripEdge; top: number }) {
    const dx = Math.sin(heading), dz = Math.cos(heading), reach = 0.85;
    let near = Infinity, edge: Seg | undefined;
    for (const s of held ? [held.seg] : this.segmentsNear(x, z, reach)) {
      if ((held?.top ?? s.top) <= y + 0.12 || s.base > y + 1.8) continue;
      const t = segParam(x,z,x+dx*reach,z+dz*reach,s.ax,s.az,s.bx,s.bz);
      if (t !== null && t < near) { near = t; edge = s; }
    }
    if (!edge) return null;
    const lip = held?.top ?? edge.top;
    if (lip - y > maxRise) return null;
    const dist = near*reach + 0.16, tx = x + dx*dist, tz = z + dz*dist;
    const top = this.groundAt(tx,tz,lip).y;
    if (Math.abs(top-lip) > 0.12 || top <= y || top-y > maxRise) return null;
    for (let i = 0; i <= 4; i++) {
      const px = x + dx * dist * i / 4, pz = z + dz * dist * i / 4;
      if (this.resolve(px, pz, 0.35, top).hit) return null;
      // Stěny přístřešku mohou být mimo dosah sondy, přesto je jeho spodek nad hlavou.
      const floors = this.floors.get(this.cellAt(px, pz));
      if (floors?.some(f => f.underside !== undefined && f.underside < top + 1.8 && f.y > top + 0.12
        && pointInRing(px, pz, f.p) && !f.holes?.some(h => pointInRing(px, pz, h)))) return null;
    }
    return { x: tx, z: tz, y: top, rise: top-y, clearAbove: true, clearSide: false };
  }

  /**
   * Nízká tenká překážka (plot, zídka, zábradlí) před běžící postavou, na které se nedá stát, ale jde ji přeskočit s oporou rukou.
   * Za ní musí být volno a pevná zem nejvýš 2,5 m pod nohama; voda a sráz přeskok nenabídnou.
   */
  vaultTarget(x: number, z: number, y: number, heading: number, reach = 1.3): { x: number; z: number; y: number; top: number; near: number; far: number } | null {
    const dx = Math.sin(heading), dz = Math.cos(heading), end = reach + 0.6;
    let near = Infinity;
    const hits: { t: number; top: number }[] = [];
    for (const s of this.segmentsNear(x, z, end)) {
      const top = Math.max(s.top, s.topB ?? s.top);
      if (top <= y + 0.12 || s.base > y + 1.8) continue;
      const t = segParam(x, z, x + dx * end, z + dz * end, s.ax, s.az, s.bx, s.bz);
      if (t === null) continue;
      hits.push({ t: t * end, top });
      near = Math.min(near, t * end);
    }
    if (near > reach) return null;
    let far = near, top = -Infinity;
    for (const h of hits) if (h.t <= near + 0.6) { far = Math.max(far, h.t); top = Math.max(top, h.top); }
    if (top - y < 0.35 || top - y > 1.25) return null;
    const land = far + 0.8, tx = x + dx * land, tz = z + dz * land;
    const g = this.groundAt(tx, tz, top);
    if (g.water || g.y > top - 0.25 || g.y < y - 2.5 || this.resolve(tx, tz, 0.35, Math.max(g.y, y - 0.3)).hit) return null;
    for (let i = 1; i <= 4; i++) if (this.resolve(x + dx * land * i / 5, z + dz * land * i / 5, 0.3, top + 0.05, 1.4).hit) return null;
    return { x: tx, z: tz, y: Math.max(g.y, y - 0.3), top, near, far };
  }

  get segmentCount(): number { let n = 0; for (const s of this.tileSegs.values()) n += s.length; return n; }

  /** Vytlačí kruh (x,z,r) ze stěn. Vrací opravenou pozici a normálu nárazu (nebo null). */
  resolve(x: number, z: number, r: number, y: number, h = 1.8, out?: { x: number; z: number; hit: boolean; nx: number; nz: number }, roofAware = false, fixedOnly = false, until = Infinity) {
    return this.resolveIn(this.grid, x, z, r, y, h, out, roofAware, fixedOnly, until);
  }

  /** Kolize s pilíři a světlostí historických kleneb. Výška od hladiny zahrnuje houpání. */
  hitsBridgeNavigation(x: number, z: number, r: number, level: number, clearance: number): boolean {
    return this.resolveIn(this.boatGrid, x, z, r, level - 0.5, clearance + 0.5).hit;
  }

  /** Pevnou trasu AI ověříme před nasazením, nikoli až v okamžiku protnutí mostu. */
  boatRouteClear(track: Polyline, radius: number, clearance: number): boolean {
    const n = Math.max(1, Math.ceil(track.length));
    for (let j = 0; j <= n; j++) {
      const [x, z] = track.sample(j * track.length / n);
      if (this.hitsBridgeNavigation(x, z, radius + 0.5, this.terrain.waterLevelNear(x, z), clearance)) return false;
    }
    return true;
  }

  /** Leží těsně za úsečkou stěny (na kterékoli straně) střecha výš, než hrdinka překročí? */
  private roofRisesBeyond(px: number, pz: number, dx: number, dz: number, y: number): boolean {
    const l = Math.hypot(dx, dz);
    if (l < 1e-6) return false;
    for (const side of [0.3, -0.3]) {
      const top = this.buildingSurfaceAt(px - dz / l * side, pz + dx / l * side);
      if (top !== undefined && top > y + 1.2) return true;
    }
    return false;
  }

  private resolveIn(grid: Map<number, Seg[]>, x: number, z: number, r: number, y: number, h: number, out = { x: 0, z: 0, hit: false, nx: 0, nz: 0 }, roofAware = false, fixedOnly = false, until = Infinity) {
    let hit = false, hnx = 0, hnz = 0;
    const roof = roofAware && grid === this.grid ? this.buildingSurfaceNear(x, z, r + 0.45) : undefined;
    const walkingOnRoof = roof !== undefined && roof > this.terrain.heightAt(x, z) + 1 && y >= roof - 0.12;
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      const ix0 = Math.floor((x - r - this.minX) / CELL), ix1 = Math.floor((x + r - this.minX) / CELL);
      const iz0 = Math.floor((z - r - this.minZ) / CELL), iz1 = Math.floor((z + r - this.minZ) / CELL);
      for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
        const arr = grid.get(iz * this.nx + ix);
        if (!arr) continue;
        for (const s of arr) {
          if (s.order! > until || (fixedOnly && (s.temporary || s.deckGuard))) continue;
          const g = s.shape!;
          if (y > Math.max(g.top, g.topB) - 0.2 || y + h < Math.min(g.base, g.endBase)) continue;
          const dx = g.bx - g.ax, dz = g.bz - g.az;
          const l2 = dx * dx + dz * dz;
          if (l2 < 1e-6) continue;
          let t = ((x - g.ax) * dx + (z - g.az) * dz) / l2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          if (g.sloped && y + h < g.base + (g.endBase - g.base) * t) continue;
          if ((s.deckGuard || s.slopedGuard) && y > g.top + (g.topB - g.top) * t - 0.2) continue;
          // Zábradlí plného parapetu stojí na desce: kdo je pod ní (podjezd), o něj nezavadí.
          if (s.noGrip && y < g.base + (g.endBase - g.base) * t - UNDER_PARAPET) continue;
          const px = g.ax + dx * t, pz = g.az + dz * t;
          // Při běhu po skutečném střešním plášti nesmí jeho obvodová stěna působit jako neprůchozí zeď;
          // stěna vyššího sousedního domu ale zastaví.
          if (walkingOnRoof && !this.roofRisesBeyond(px, pz, dx, dz, y)) continue;
          const ox = x - px, oz = z - pz;
          const d2 = ox * ox + oz * oz;
          if (d2 < r * r) {
            const d = Math.sqrt(d2) || 1e-4;
            const push = r - d;
            const nx = ox / d, nz = oz / d;
            x += nx * push; z += nz * push;
            hnx = nx; hnz = nz;
            hit = true; moved = true;
          }
        }
      }
      if (!moved) break;
    }
    out.x = x; out.z = z; out.hit = hit; out.nx = hnx; out.nz = hnz;
    return out;
  }

  /**
   * Výška povrchu pod bodem. yHint = aktuální výška (kvůli mostům: most jen když jsme nad ním nebo těsně pod).
   * level = hladina řeky v bodě (úsek mezi jezy, viz src/world/river.ts); mimo vodu = y.
   */
  portalRoof?: (x:number,z:number)=>number|undefined;
  /** podlaha otevřeného zářezu před ústím tunelu (`portalFloorAt`) */
  portalFloor?: (x: number, z: number) => number | undefined;
  /** Dno otevřeného zářezu lanovky u Újezdu (`FunicularCut.height`): uvnitř obrysu nahradí terén, lávka nad ním zůstává v `deckAt`. */
  trenchFloor?: (x: number, z: number) => number | undefined;
  /** Surface flooding outside the channel (depth mask from FloodLayer); null means dry land. */
  floodAt?: (x: number, z: number) => { depth: number; level: number } | null;
  /** obálky vlastních modelů památek i s věžemi nad kolizí (plní Landmarks, čte blízká rovina kamery) */
  readonly modelBoxes = new Map<string, ModelBox>();
  /** Trať a nástupiště lanovky nad terénem. `soffit` = podhled, pod kterým se dá projít; bez něj je pod plochou plné těleso. */
  readonly railDecks: ((x: number, z: number) => { y: number; soffit?: number } | undefined)[] = [];
  /** okolí všech vrstev trati lanovky [x0, z0, x1, z1]; jinde ve městě se vrstvy vůbec neprocházejí */
  railDeckBounds?: readonly [number, number, number, number];
  private nearRail(x: number, z: number): boolean { const b = this.railDeckBounds; return !!b && x > b[0] && x < b[2] && z > b[1] && z < b[3]; }
  /** okolí vrstev s volným místem pod nimi [x0, z0, x1, z1]; jinde je paprsek kamery nehledá */
  railDeckArea?: readonly [number, number, number, number];
  /** Small independent sports surfaces (e.g. a waterside board) compose with the existing ramp callback. */
  readonly sportSurfaces: ((x: number, z: number) => number | undefined)[] = [];
  groundAt(x: number, z: number, yHint = Infinity, out = { y: 0, water: false, bridge: false, level: 0 }, bore?: Bore, rise?: number, noDeck?: boolean) {
    const contact = bore?.contact(x, z, 0);
    if (contact && !contact.hit) return groundResult(out, contact.y);
    let y = this.streetTerrain(x,z);
    const open = this.trenchFloor?.(x, z) ?? this.portalFloor?.(x, z);
    if (open !== undefined) y = open;
    else {
      const roof = this.portalRoof?.(x,z);
      if(roof!==undefined) y=Math.max(y,roof);
    }
    // plavidla (yHint −∞) se řídí jen maskou řeky, jinak by uvázla na mělčině u břehu a v kanálu v Troji
    const afloat = yHint === -Infinity;
    let pool = (afloat ? 0 : this.terrain.water.swimPool?.(x, z)) || this.terrain.water.pool(x, z);
    // Před zdmi věže je původní svah vyříznutý. Vodu až k líci doplňuje
    // lem, i když už v hrubé masce řeky břeh končí.
    const cut = !afloat && this.terrain.inCharlesFoot?.(x, z, y);
    if (cut && !pool) pool = this.terrain.water.shoreAt?.(x, z) ?? 0;
    // maska sahá místy pár metrů na svah břehu: co se kreslí nad hladinou nebo do pasu pod ní, je pro postavu pevná zem
    if (pool && !afloat && !cut && this.terrain.water.lockLevelAt?.(x, z) === undefined && y > this.terrain.water.levels[pool] - WADE_DEPTH && !(this.terrain.quayAt?.(x, z) < 0)) pool = 0;
    const flood = pool ? null : this.floodAt?.(x, z) ?? null;
    let water = pool > 0 || !!flood;
    const level = pool ? this.terrain.water.levelAt(x, z, pool) : flood?.level ?? y;
    // River bed is lowered below its surface; flooded land keeps its surveyed terrain elevation.
    if (pool) y = Math.min(y, level - 2.5);
    else if (!flood) {
      const shore = this.terrain.water.shoreLevel?.(x, z);
      if (shore !== undefined) y = Math.max(y, shore - WADE_DEPTH);
    }
    const streetHint = afloat ? lowerStreetHint(x, z, yHint) : yHint;
    // Pruh mezi rubem zdi a terénem patří k tělesu ulice. Platí jen v půdorysu
    // skutečně načtené vyvýšené vozovky, kde hráč nemůže zůstat pod jejím lícem.
    const street = this.raisedRoads.at(x, z, !afloat && underBenesRoadEdge(x, z) ? Infinity : streetHint);
    if (street > y) {
      // rastr vody má 4 m, okraj silnice na nábřeží do něj může zasahovat; dál ale nesmíme přeskočit most ani korunu zdi nad ní
      if (pool && street > level) water = false;
      y = street;
    }
    const approach = afloat ? undefined : this.bridges.quayApproachAt?.(x, z);
    if (approach !== undefined && approach > y) {
      y = approach;
      if (y > level) water = false;
    }
    // vyšší patro platí, jen když je u nohou: kdo jde po cestě pod mostem, zůstane dole
    let rail = -Infinity;
    if (this.nearRail(x, z)) for (const at of this.railDecks) { const d = at(x, z); if (d && d.y > rail && (d.soffit === undefined || d.y <= yHint + RAIL_STEP)) rail = d.y; }
    if (rail > y) return groundResult(out, rail);
    // V klínu horní desky může základní profil vrátit spodní patro.
    // Doprava předává vodítko až 2 m nad povrchem. Pod mostem naopak
    // bereme jen desku u nohou (vodítko pod koly přidává 30 cm).
    const quayStair = yHint === -Infinity ? undefined : this.bridges.jiraskuvStairs?.floorAt(x, z);
    if (quayStair !== undefined && quayStair <= yHint + .3) return groundResult(out, quayStair);
    let deck = this.bridges.deckAt(x, z, undefined, undefined, yHint, undefined, y);
    if (!noDeck && deck !== null && Number.isFinite(yHint)) {
      // Na vysoké rampě dovol návazné desce stoupat o krok. U země by tato
      // tolerance vytáhla chodce z pěšiny na překrývající se mostovku.
      const elevated = yHint - y > 3;
      const ceiling = yHint + (elevated ? 0.65 : 0.1);
      if (deck < yHint - 1.2) {
        const upper = this.bridges.deckAt(x, z, ceiling, undefined, undefined, undefined, y);
        if (upper !== null && upper > deck && upper >= yHint - STREET_DECK) deck = upper;
      } else if (deck > yHint + (elevated ? 1.2 : STREET_DECK)) {
        const lower = this.bridges.deckAt(x, z, ceiling, undefined, undefined, undefined, y);
        if (lower !== null && lower >= yHint - 0.45) deck = lower;
      }
    }
    // Pod klesajícím nájezdem cyklostezky 26226914 se horní deska dostává
    // do dosahu kroku i při stání na zemi. Zachovej bližší spodní povrch.
    if (deck !== null && z < 5180 && onStrakonickaCycleApproach(x, z, 2) &&
        deck > yHint + 0.1 && Math.abs(yHint - y) < deck - yHint) deck = null;
    // Při postavení hráče v podchodu přichází výška ulice ze streetAt.
    // Nezaměnit ji při druhém dotazu za překrývající se lávku.
    if (deck !== null && deck > yHint + 0.2 && Math.abs(yHint - y) < 0.1 && (onVltavskaUnderpass(x, z) || onBarrandovCycleUnderpass(x, z))) noDeck = true;
    // `noDeck`: chodec, který jde pod mostem po vypsané pěšině (Player)
    if (!noDeck && deck !== null && deck <= yHint + 1.2 && (approach === undefined || deck >= y)) {
      return groundResult(out, deck, false, true);
    }
    if (this.castleStairs && this.castleStairTiles.size) {
      const floor = castlePath.floorAt(this.castleStairs, x, z, this.castleStairTiles.values());
      if (floor !== undefined) return groundResult(out, floor);
    }
    const stair = this.nusle && this.nusleTiles.size ? nusleFloorAt(this.nusle, x, z, this.nusleTiles.values()) : undefined;
    if (stair !== undefined) return groundResult(out, stair);
    const ice = this.rinkFloorAt?.(x, z);
    if (ice !== undefined && ice > y) return groundResult(out, ice);
    const crown = this.crownAt?.(x, z, yHint);
    if (crown !== undefined && crown < y && !water && this.sunkenCrown?.(x, z) && this.terrain.quayAt(x, z) < 0 && y === this.streetTerrain(x, z)) {
      return groundResult(out, crown);
    }
    const infill = this.quayInfillAt?.(x, z, yHint);
    let sport = Math.max(y, infill ?? -Infinity, this.sportSurface?.(x, z) ?? -Infinity);
    for (const surface of this.sportSurfaces) sport = Math.max(sport, surface(x, z) ?? -Infinity);
    let best = crown !== undefined && crown > sport ? crown : sport;
    if (rise !== undefined) {
      // `floorsAbove`: nápovědou je až nalezená ulice; na ní závisí jen koruny a podlahy se střechami
      yHint = best + rise;
      const above = this.crownAt?.(x, z, yHint);
      best = above !== undefined && above > sport ? above : sport;
    }
    // Bez výškové nápovědy jde o dotaz na ulici (spawn, chodci), nikoli na střechu.
    if (Number.isFinite(yHint)) {
      const cell = this.cellAt(x, z);
      const floors = this.floors.get(cell);
      if (floors) for (const f of floors) {
        // Běžná tolerance střechy je nižší než výška jednoho stupně.
        const reach = yHint + (f.stair ? .25 : .12);
        if (f.wallHeight === undefined && (f.y > reach || f.y <= best)) continue;
        if (!pointInRing(x, z, f.p) || f.holes?.some(h => pointInRing(x, z, h))) continue;
        const top = f.wallHeight === undefined ? f.y : wallTop(this.height, x, z, f.wallHeight);
        if (top <= reach && top > best) best = top;
      }
      for (const chunk of this.roofFaces.get(cell) ?? []) for (let j = chunk.start; j < chunk.end; j++) {
        const i = chunk.indices[j];
        const top = indexedRoofHeight(chunk.data, i, x, z);
        if (top !== undefined && top <= yHint + 0.12 && top > best) best = top;
      }
    }
    if (best > y) return groundResult(out, best);
    return groundResult(out, y, water, false, water ? level : y);
  }

  /**
   * Totéž co `groundAt(x, z, groundAt(x, z).y + rise).y` jedním průchodem: ulice a na ní podlahy a střechy nejvýš `rise`
   * nad ní. Kolize fyziky se tak ptají na tisíce bodů.
   */
  floorsAbove(x: number, z: number, rise: number): number {
    return this.groundAt(x, z, Infinity, undefined, undefined, rise).y;
  }

  /**
   * Povrch ulice, když neznáme výšku člověka ani vozu: nábřeží a nízké mostky nad terénem platí, vysoký most nad hlavou ne.
   */
  streetAt(x: number, z: number): ReturnType<Collision['groundAt']> {
    // Dolní trasy u Vltavské a Barrandova začínají přímo pod deskou.
    // Při nástupu z ulice potřebuje hráč spodní podlahu už před prvním krokem.
    if (onVltavskaUnderpass(x, z) || onBarrandovCycleUnderpass(x, z)) return this.groundAt(x, z, Infinity, undefined, undefined, undefined, true);
    const any = this.groundAt(x, z), low = this.streetTerrain(x,z);
    if (any.bridge && (onStrakonickaCycleApproach(x, z) || onBarrandovWalk(x, z))) return any;
    const spiral = sporilovExitHint(x, z);
    if (any.bridge && spiral !== undefined) return this.groundAt(x, z, spiral);
    return any.bridge && any.y > low + STREET_DECK ? this.groundAt(x, z, lowerStreetHint(x, z, low)) : any;
  }

  /**
   * Hladina řeky do 12 m od bodu, i když je bod podle masky na suchu: u břehu klesá terén pod hladinu dřív, než maska začne.
   * U jezu platí nižší z obou hladin, aby se kamera na břehu pod jezem nezvedla k horní vodě. Kde je na břehu voda
   * dokreslená (`shoreLevel`, #1584), platí přesně její hladina.
   */
  waterNear(x: number, z: number): number | undefined {
    const water: Terrain['water'] & { shoreLevel?(x: number, z: number): number | undefined } = this.terrain.water;
    const shore = water.shoreLevel?.(x, z);
    if (shore !== undefined) return shore;
    let level = Infinity;
    for (let dz = -12; dz <= 12; dz += 4) for (let dx = -12; dx <= 12; dx += 4) {
      const pool = water.pool(x + dx, z + dz);
      if (pool) level = Math.min(level, water.levelAt(x + dx, z + dz, pool));
    }
    return level === Infinity ? undefined : level;
  }

  /** Podhled mostu, který je nad tělem ve výšce `y` (deska do 1,2 m nad ním je podle `groundAt` zem). */
  soffitAt(x: number, z: number, y: number): number | undefined {
    const deck = this.bridges.deckAt(x, z);
    if (deck === null || deck <= y + 1.2) return undefined;
    if (inPrubezna(x,z)) return this.bridges.prubezna?.underside(x,z) ?? deck - DECK_SLAB;
    return this.bridges.cech?.approachSoffit(x, z) ?? this.bridges.railSoffitAt?.(x, z) ?? deck - DECK_SLAB;
  }

  /** Nejvyšší skutečná střecha v bodě: IPR trojúhelník, OSM náhradní plocha nebo rovná deska. */
  buildingSurfaceAt(x: number, z: number, below = Infinity): number | undefined {
    let best = -Infinity;
    const cell = this.cellAt(x, z);
    for (const f of this.floors.get(cell) ?? []) {
      if (f.underside !== undefined && f.underside > below) continue;
      if (!pointInRing(x, z, f.p) || f.holes?.some(h => pointInRing(x, z, h))) continue;
      const top = f.wallHeight === undefined ? f.y : wallTop(this.height, x, z, f.wallHeight);
      if (top > best) best = top;
    }
    for (const chunk of this.roofFaces.get(cell) ?? []) for (let j = chunk.start; j < chunk.end; j++) {
      const i = chunk.indices[j];
      const top = indexedRoofHeight(chunk.data, i, x, z, 0);
      if (top !== undefined && top > best) best = top;
    }
    return Number.isFinite(best) ? best : undefined;
  }

  /** Nejvyšší střešní plocha pod kapslí; čtyři okrajové sondy pokrývají botu na úzké římse. */
  buildingSurfaceNear(x: number, z: number, radius: number): number | undefined {
    return this.buildingSupportNear(x, z, radius)?.y;
  }

  /** Nejbližší bod skutečné střešní plochy pod kapslí; pomůže podepřít botu na úzké hraně. */
  buildingSupportNear(x: number, z: number, radius: number): { x: number; z: number; y: number } | undefined {
    let best: { x: number; z: number; y: number; d2: number } | undefined;
    const consider = (px: number, pz: number) => {
      const y = this.buildingSurfaceAt(px, pz);
      if (y === undefined || y <= this.terrain.heightAt(px, pz) + 1) return;
      const d2 = (px - x) ** 2 + (pz - z) ** 2;
      if (d2 <= radius * radius && (!best || d2 < best.d2)) best = { x: px, z: pz, y, d2 };
    };
    consider(x, z);
    for (const r of [radius * 0.5, radius]) for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      consider(x + Math.cos(a) * r, z + Math.sin(a) * r);
    }
    if (!best) return undefined;
    return { x: best.x, z: best.z, y: best.y };
  }

  /** Nejvyšší skutečná opora v bodě: terén, mostovka, IPR/OSM střecha nebo rovná deska. */
  solidSurfaceAt(x: number, z: number, below = Infinity): number {
    const floor = this.trenchFloor?.(x, z);
    let best = floor ?? this.terrain.heightAt(x, z);
    const deck = this.bridges.deckAt(x, z);
    // pod lávkou přes otevřený zářez není mostovka oporou, brání jen těsně pod sebou
    if (deck !== null && !(floor !== undefined && below < deck - 0.5)) best = Math.max(best, deck);
    if (this.nearRail(x, z)) for (const at of this.railDecks) { const d = at(x, z); if (d && (d.soffit === undefined || below >= d.soffit)) best = Math.max(best, d.y); }
    return Math.max(best, this.buildingSurfaceAt(x, z, below) ?? -Infinity);
  }

  /** Bezpečná část 3D paprsku kamery; stěny i střešní plochy jsou ověřeny v krátkých úsecích. */
  cameraClearFraction(from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }): number {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const length = Math.hypot(dx, dy, dz);
    if (length < 0.05) return 1;
    const steps = Math.ceil(length / 0.4);
    let px = from.x, py = from.y, pz = from.z;
    for (let i = 1; i <= steps; i++) {
      const f = i / steps, x = from.x + dx * f, y = from.y + dy * f, z = from.z + dz * f;
      const surface = this.solidSurfaceAt(x, z, y);
      if (y < surface + 0.15) return (i - 1) / steps;
      const horizontal = Math.hypot(x - px, z - pz);
      if (horizontal > 0.02 && this.rayDistance(px, pz, x, z, (py + y) * 0.5) < horizontal - 0.04)
        return (i - 1) / steps;
      px = x; py = y; pz = z;
    }
    return 1;
  }

  /** Volný prostor pod překladem, bez venkovních sloupů zasahujících do stropu. */
  insideBuildingPassage(x: number, z: number): boolean {
    return this.footprints.query(x, z, 0, [], false)
      .some(({ info }) => !!info.passage && inPassage(info.passage, x, z));
  }

  /** Celé obrysy z jediné buňky. Dosah původního paprsku zůstává jen pro kompatibilitu. */
  inside(x: number, z: number, y: number, _reach = 400, body = 1.8): boolean {
    for (const f of this.footprints.query(x, z, 0, [], false)) {
      if (containsBody(f, x, z, y, this.height, body)) return true;
    }
    return false;
  }

  /** Resumable equivalent of !inside(x,z,y+.45) && !resolve(x,z,r,y).hit. */
  *walkClearSteps(x: number, z: number, r: number, y: number): Generator<'query' | 'inside' | 'cell' | 'segment', boolean> {
    yield 'query';
    for (const f of this.footprints.query(x, z, 0, [], false)) {
      yield 'inside';
      if (containsBody(f, x, z, y + 0.45, this.height)) return false;
    }
    const ix0 = Math.floor((x - r - this.minX) / CELL), ix1 = Math.floor((x + r - this.minX) / CELL);
    const iz0 = Math.floor((z - r - this.minZ) / CELL), iz1 = Math.floor((z + r - this.minZ) / CELL);
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      yield 'cell';
      for (const s of this.grid.get(iz * this.nx + ix) ?? []) {
        yield 'segment';
        if (y > Math.max(s.top, s.topB ?? s.top) - 0.2 || y + 1.8 < Math.min(s.base, s.endBase ?? s.base)) continue;
        const dx = s.bx - s.ax, dz = s.bz - s.az, length2 = dx * dx + dz * dz;
        if (length2 < 1e-6) continue;
        const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / length2));
        if (s.endBase !== undefined && y + 1.8 < s.base + (s.endBase - s.base) * t) continue;
        if ((s.deckGuard || s.slopedGuard) && y > s.top + ((s.topB ?? s.top) - s.top) * t - 0.2) continue;
        if (s.noGrip && y < s.base + ((s.endBase ?? s.base) - s.base) * t - UNDER_PARAPET) continue;
        const ox = x - (s.ax + dx * t), oz = z - (s.az + dz * t);
        if (ox * ox + oz * oz < r * r) return false;
      }
    }
    return true;
  }

  /** nejbližší místo mimo budovy a zdi (do maxR metrů od bodu), např. výstup z vozu ve stanici; null = nic volného */
  freeSpot(x: number, z: number, r = 0.4, maxR = 40, yHint?: number): { x: number; z: number } | null {
    const ok = (px: number, pz: number) => {
      // Bez nápovědy zachová výběr povrchu při spawnu, včetně mostovky.
      const { y, water } = this.groundAt(px, pz, yHint);
      // inside v úrovni těla (+0,5 m): pod nízkou částí budovy (podloubí, viadukt, spodní hrana 2 m nad zemí) by hráč
      // stál hlavou v konstrukci
      return !water && !this.inside(px, pz, y + 0.5) && !this.sealed.some((ring) => pointInRing(px, pz, ring))
        && !this.resolve(px, pz, r, y).hit;
    };
    if (ok(x, z)) return { x, z };
    for (let d = 2; d <= maxR; d += 2) {
      const n = Math.max(8, Math.round(d * 1.5));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
        if (ok(px, pz)) return { x: px, z: pz };
      }
    }
    return null;
  }

  /** Průchod při výstupu: přesný průsečík v půdorysu a výška celé postavy v místě stěny. */
  blocksExit(from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }): boolean {
    const seen = new Set<Seg>();
    let blocked = false;
    this.forCells(from.x, from.z, to.x, to.z, (k) => {
      if (blocked) return;
      for (const s of this.grid.get(k) ?? []) {
        if (seen.has(s)) continue;
        seen.add(s);
        const t = segParam(from.x, from.z, to.x, to.z, s.ax, s.az, s.bx, s.bz);
        // Pokud je střed vozu už na ose stěny, smí se od ní vzdálit. Další stěny stále blokují.
        if (t === null || t <= 1e-6) continue;
        const y = from.y + (to.y - from.y) * t;
        let base = s.base, top = Math.max(s.top, s.topB ?? s.top);
        if (s.deckGuard || s.slopedGuard) {
          const u = segParam(s.ax, s.az, s.bx, s.bz, from.x, from.z, to.x, to.z)!;
          base += ((s.endBase ?? s.base) - s.base) * u;
          top = s.top + ((s.topB ?? s.top) - s.top) * u;
        }
        if (y <= top - 0.2 && y + 1.8 >= base) {
          blocked = true;
          return;
        }
      }
    });
    return blocked;
  }

  /** Zakrývá výhled z oka na vzdálený bod terén nebo zdi domů? Domy jen v načteném okolí, dál rozhoduje terén. */
  viewBlocked(x: number, y: number, z: number, tx: number, ty: number, tz: number): boolean {
    const l = Math.hypot(tx - x, tz - z), near = Math.min(1, 900 / l), n = Math.floor(l / 40);
    const reach = l * near - 0.01;
    if (this.rayDistance(x, z, x + (tx - x) * near, z + (tz - z) * near, y, true, y + (ty - y) * near, reach) < reach) return true;
    // u oka a u cíle se nehlídá: tam by rozhodoval svah, na kterém stojí
    for (let k = 1; k < n; k++) { const t = k / n; if (this.terrain.heightAt(x + (tx - x) * t, z + (tz - z) * t) > y + (ty - y) * t + 2) return true; }
    return false;
  }

  /**
   * Paprsek kamery vs. stěny (2D) — vrátí zkrácenou vzdálenost. `enough`: stačí vědět, že něco stojí blíž; první
   * takový zásah se vrátí hned (nemusí být nejbližší), zbytek dráhy se neprochází.
   */
  rayDistance(x0: number, z0: number, x1: number, z1: number, y: number, fixedOnly = false, y1 = y, enough = -1, pastRamp = false): number {
    const dx = x1 - x0, dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) return len;
    let best = len;
    const scan = (cx: number, cz: number) => {
      for (const s of this.grid.get(cz * this.nx + cx) ?? []) {
        // Parapet brání pohybu, ale nemění vějíř světla ani výhled kamery.
        if (s.deckGuard || (fixedOnly && s.temporary) || (pastRamp && s.ramp)) continue;
        const ex = s.bx - s.ax, ez = s.bz - s.az;
        const den = dx * ez - dz * ex;
        if (Math.abs(den) < 1e-6) continue;
        const u = ((s.ax - x0) * ez - (s.az - z0) * ex) / den;
        const v = ((s.ax - x0) * dz - (s.az - z0) * dx) / den;
        if (u < 0 || u > 1 || v < 0 || v > 1) continue;
        const base = s.base + ((s.endBase ?? s.base) - s.base) * v;
        const top = s.top + ((s.topB ?? s.top) - s.top) * v;
        const at = y + (y1 - y) * u;
        if (at >= base && at <= top) best = Math.min(best, u * len);
      }
    };
    // Projít buňky po trase paprsku (DDA), aby se neztratila buňka protnutá jen u rohu.
    let ix = Math.floor((x0 - this.minX) / CELL), iz = Math.floor((z0 - this.minZ) / CELL);
    const endIx = Math.floor((x1 - this.minX) / CELL), endIz = Math.floor((z1 - this.minZ) / CELL);
    const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0, stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;
    const tDeltaX = stepX ? CELL / Math.abs(dx) : Infinity, tDeltaZ = stepZ ? CELL / Math.abs(dz) : Infinity;
    let tMaxX = stepX ? (stepX > 0
      ? (this.minX + (ix + 1) * CELL - x0) / dx
      : (x0 - (this.minX + ix * CELL)) / -dx) : Infinity;
    let tMaxZ = stepZ ? (stepZ > 0
      ? (this.minZ + (iz + 1) * CELL - z0) / dz
      : (z0 - (this.minZ + iz * CELL)) / -dz) : Infinity;
    const maxSteps = Math.abs(endIx - ix) + Math.abs(endIz - iz) + 1;
    for (let step = 0; step < maxSteps; step++) {
      scan(ix, iz);
      if (best < enough) return best;
      if (ix === endIx && iz === endIz) break;
      if (tMaxX > 1 && tMaxZ > 1) break;
      if (tMaxX < tMaxZ) { ix += stepX; tMaxX += tDeltaX; }
      else if (tMaxZ < tMaxX) { iz += stepZ; tMaxZ += tDeltaZ; }
      else {
        // Přesný průchod rohem: ověř i obě boční buňky, které se dotýkají bodu rohu.
        scan(ix + stepX, iz);
        scan(ix, iz + stepZ);
        ix += stepX; iz += stepZ; tMaxX += tDeltaX; tMaxZ += tDeltaZ;
      }
    }
    // Konec na hraně proti směru pohybu leží v buňce na opačné straně, než kam DDA došla.
    if (ix !== endIx || iz !== endIz) scan(endIx, endIz);
    return best;
  }

  /** Přesný paprsek kamery (i dronu) s proměnnou výškou, počítá i stěny nad průchody a zvednutá patra; na rozdíl od 2D rayDistance respektuje výšku v místě stěny. */
  rayDistance3d(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number | null {
    const dx = x1 - x0, dz = z1 - z0, dy = y1 - y0;
    const len3 = Math.hypot(dx, dy, dz);
    if (len3 < 1e-8) return null;
    // Zásah leží v obdélníku paprsku i zdi a `addSeg` zeď zapsal do všech buněk jejího obdélníku: krátkému paprsku
    // kamery (většina volání, několikrát za snímek) stačí buňky jeho obdélníku, bez přechodných množin.
    const ix0 = Math.floor((Math.min(x0, x1) - 1e-6 - this.minX) / CELL), ix1 = Math.floor((Math.max(x0, x1) + 1e-6 - this.minX) / CELL);
    const iz0 = Math.floor((Math.min(z0, z1) - 1e-6 - this.minZ) / CELL), iz1 = Math.floor((Math.max(z0, z1) + 1e-6 - this.minZ) / CELL);
    let best = Infinity;
    if ((ix1 - ix0 + 1) * (iz1 - iz0 + 1) <= RAY_BOX_CELLS) {
      for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) best = this.rayCell(iz * this.nx + ix, x0, y0, z0, dx, dy, dz, best);
    } else {
      // Sample at half a grid cell, then visit neighbouring cells. Unlike the full bounding rectangle, this stays
      // linear for a long diagonal arm; the one-cell margin still covers every cell touched between samples.
      const cells = new Set<number>();
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / (CELL / 2)));
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const cx = Math.floor((x0 + dx * t - this.minX) / CELL);
        const cz = Math.floor((z0 + dz * t - this.minZ) / CELL);
        for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) cells.add((cz + oz) * this.nx + cx + ox);
      }
      for (const cell of cells) best = this.rayCell(cell, x0, y0, z0, dx, dy, dz, best);
    }
    best *= len3;
    best = Math.min(best, this.railDeckHit(x0, y0, z0, x1, y1, z1) ?? Infinity);
    return best === Infinity ? null : best;
  }

  /** Nejbližší zásah zdí buňky jako podíl paprsku (nejvýš `best`); zeď z více buněk smí projít znovu, výsledek se nemění. */
  private rayCell(cell: number, x0: number, y0: number, z0: number, dx: number, dy: number, dz: number, best: number): number {
    for (let g = 0; g < 2; g++) {
      const segs = (g ? this.sightGrid : this.grid).get(cell);
      if (!segs) continue;
      for (const seg of segs) {
        if (seg.deckGuard) continue;
        const ex = seg.bx - seg.ax, ez = seg.bz - seg.az;
        const den = dx * ez - dz * ex;
        if (Math.abs(den) < 1e-9) continue;
        const ax = seg.ax - x0, az = seg.az - z0;
        const t = (ax * ez - az * ex) / den;
        if (t < 0 || t > 1 || t >= best) continue;
        const u = (ax * dz - az * dx) / den;
        if (u < 0 || u > 1) continue;
        const y = y0 + dy * t;
        const base = seg.base + ((seg.endBase ?? seg.base) - seg.base) * u;
        const top = seg.top + ((seg.topB ?? seg.top) - seg.top) * u;
        if (y >= base && y <= top) best = t;
      }
    }
    return best;
  }

  /** Vzdálenost, ve které paprsek vejde do mostovky nebo plošiny lanovky. Začátek uvnitř desky se nepočítá. */
  private railDeckHit(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number | null {
    const box = this.railDeckArea;
    if (!box || Math.max(x0, x1) < box[0] || Math.min(x0, x1) > box[2] || Math.max(z0, z1) < box[1] || Math.min(z0, z1) > box[3]) return null;
    const length = Math.hypot(x1 - x0, y1 - y0, z1 - z0), n = Math.ceil(length / 0.12);
    let inside = true;
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, z = z0 + (z1 - z0) * t;
      const now = this.railDecks.some((at) => { const d = at(x, z); return d?.soffit !== undefined && y > d.soffit && y < d.y; });
      if (now && !inside) return length * (i - 1) / n;
      inside = now;
    }
    return null;
  }
}

function segIntersect(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): boolean {
  const d = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx);
  if (Math.abs(d) < 1e-9) return false;
  const u = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / d;
  const v = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / d;
  return u >= -0.05 && u <= 1.05 && v >= 0 && v <= 1;
}

/** parametr t ∈ [0, 1] průsečíku úsečky a→b s úsečkou c→d (prodlouženou o podíl `slack`), nebo null */
function segParam(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number, slack = 0): number | null {
  const d = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx);
  if (Math.abs(d) < 1e-9) return null;
  const u = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / d;
  const v = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / d;
  return u >= 0 && u <= 1 && v >= -slack && v <= 1 + slack ? u : null;
}
