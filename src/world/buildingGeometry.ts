import { isVinohradyTheatre } from './vinohradyPlan';
import { vinohradyTheatre } from './vinohradyTheatre';
import { florencMuseum } from './florencMuseum';
import { isFlorencMuseum } from './florencMuseumPlan';
import { KORUNA, KORUNA_EAVE, KORUNA_PLAN, korunaRoof, korunaStone } from './koruna';
import { antonin, isAntonin } from './antonin';
import { BARRACKS, BARRACKS_PLAN, JOSEPH, squareEdge, squareFront } from './republicSquare';
import { drawTollhouse } from './tollhouse';
import { tollhousePart, tollPoint } from './tollhousePlan';
import { hasLowerWing, hasMeasuredWing, hasSplitWings, splitRidge, splitWingEdge } from './roofWings';
import { roofWingFronts } from './roofWingFronts';
import { BURGRAVE_WALL, burgraveWall } from './burgraveWall';
import { PRACHARNA, pracharna, powderRoof } from './pracharna';
import { BURGRAVE, burgrave, burgraveRoof } from './vysehradBurgrave';
import { LETNA_CHATEAU } from './letnaSteps';
import { letnaChateau } from './letnaChateau';
import { TRCKA, TRCKA_EAVE, TRCKA_PLAN, trckaPlaster, trckaFront, trckaFaces, trckaRidges } from './trckaHouse';
import { SCHOOL_EAVE, SCHOOL_PLASTER_PACK, SCHOOL_RIDGE, schoolFront, schoolPlaster, TYN_SCHOOL } from './tynSchool';
import { isPetrinChurch, PETRIN_CHURCH, petrinChurch } from './petrinChurch';
import { strakaFenceMesh } from './strakaFenceMesh';
import { sampleHeight } from './heightfield';
import { STRAKA, strakaChimneys, strakaDome, strakaRoof } from './strakaAcademy';
import { WIEHL, WIEHL_EAVE, wiehlFront, wiehlRoof } from './wiehl';
import { SMETANA, SMETANA_ROOF, smetanaFront, smetanaRoof } from './smetanaMuseum';
import { LAZANSKY, palaceDormers, palaceFront } from './lazanskyPalace';
import { MORZIN, morzinPalace, morzinRoof } from './morzinPalace';
import { COLLOREDO, COLLOREDO_PASSAGE, COLLOREDO_PIER, COLLOREDO_PLASTER, colloredoFront, colloredoPlaster, colloredoRoof, colloredoStreetEdge } from './colloredoPalace';
import { MARTINICKY, martinickyFront } from './martinickyPalace';
import { TUSCAN, tuscanCopper, tuscanFront, tuscanPavilionRoof, tuscanPlaster } from './tuscanPalace';
import { ARCHBISHOP, archbishopFront, passageStone } from './archbishopPalace';
import { CLAM_GALLAS, clamCovers, clamGallasPanes } from './clamGallasPlan';
import { MODEL_PANE } from './shopRooms';
import { triangulateBuildingShape } from './buildingTriangulation';
import { wingPlane, wingRoof, type WingRoof } from './wingRoof';
import { flatEaves } from './iprFlatEaves';
import { PartyWalls } from './iprPartyWalls';
import sharedWalls from '../data/sharedWalls.json';
import { floodCells, splitFlooded, type FloodCell, type FloodCorner, type WaterAt } from './floodWalls';
import { coplanarWalls, cutKey, splitWall, type WallCut, type WallItem, type WallPlan } from './coplanarWalls';
import { packCentreStrips } from './iprCentreStrips';
import { packBackBands } from './iprBackBands';
import { packJosefovStrips } from './iprJosefovStrips';
import { packBoundary, packRange, packNerudovaSouth, packNerudovaEast, packSlantedStrips, packRytirskaStrips, packTrzisteEast, packTrzisteStrips } from './iprTrzisteStrips';
import { IprWallReduction } from './iprWallReduction';
import { packBuildingStrips, type BuildingStrip } from './buildingStrips';
import { districtBandProfile, districtHallRoofRise } from './districtFacadeProfiles';
import { packRoofCaps, type CapRange } from './roofCapRange';
import { FLAT_COVER, flatBoxes, flatCover, type FlatBox } from './flatRoofs';
// Stavba geometrie budov do typovaných polí (běží ve Web Workeru, hlavní vlákno jen vytvoří BufferGeometry).
// LOD0: plný detail (stěny s okny v shaderu přes aFac, sedlové/valbové střechy, jehlany, dvory).
// LOD1: zjednodušené bloky (obrys většinou do 8 bodů, velké členité budovy do 32, jednoduchá střecha, bez oken) pro vzdálené dlaždice.
// LOD2/LOD3: totéž bez malých budov a s obrysem nahrazeným nejmenším opsaným obdélníkem (velká vzdálenost).
import { mappedBalconies, panelBalconies, type Balcony } from './balcony';
import { addOpenCanopy, canopyColor, canopyColumns, canopySlab, isOpenCanopy } from './openCanopy';
import { classifyBuilding, SURVEYED_PITCH } from './buildingClass';
import { addInsurancePortal, INSURANCE_CENTRE, INSURANCE_PORTAL } from './insurancePortal';
import { addRichterPortico, RICHTER_CENTRE, RICHTER_PORTICO } from './richterPortico';
import { addSchierPortal, SCHIER_CENTRE, SCHIER_PORTAL } from './schierPortal';
import { addSaxonPortal, SAXON_CENTRE, SAXON_PORTAL } from './saxonPortal';
import { LAMB_GABLE_FACE, stoneLambFacade } from './stoneLambFacade';
import { KOUNICKY, KOUNICKY_COLOUR, kounickyFacade, kounickyFrontEdge, kounickyPlaster } from './kounickyFacade';
import { addSurveyedFacade, BLACK_EAGLE, BLACK_EAGLE_COLOUR, surveyedFacade } from './surveyedFacade';
import { GLASS_DOME_FACADE, TERMINAL_HALL_ID } from './terminalFacade';
import { BABA_VILLAS } from '../data/babaColony';
import { STATION_VENT_FACADE } from './stationVentsFacade';
import { modernFacadeProfile } from './modernFacadeProfile';
import { roofCover } from './roofShade';
import { osmMaterialColour as safeColor, osmRoofColour, PLASTER_TONES as FACADES } from './facadeColour';
import { COVER, addSurveyedRoof, roofDetails, type RoofDetail } from './roofDetails';
import { CORNER_CODE, surveyedCornerCode, surveyedCornerRoof } from './surveyedCornerFronts';
import { Color, Vector2 } from 'three';
import type { BuildingRec, LodBuilding, TerrainData } from '../data/types';
import { ROOF_TONES, type RoofColour } from '../data/roofColoursFile.mjs';
import { hash01, pointInRing, ringArea } from '../core/util';
import { VITUS_STONE, vitusMasonry, CHURCH_NAMES, CHURCH_SOLID_WALL_FLAG, isBaroqueChurch, isChurchBuilding, isHiddenBuilding, stoneWalls, TOWER_FLAG, TOWER_PITCH } from './landmarkRules';
import { isArcade } from './passageRoad';
import { ARCADE_CEILING, PASSAGE_DEPTH, PASSAGE_H, PASSAGE_PLASTER, PASSAGE_FIXTURE, wallPieces, passageFacadeCuts, type PassageFacadeCut, type PassagePlan } from './passageShape';
import { windowHeadProfile } from './windowRelief';
import { ARCADE_H, ARCADE_SINK, ARCADE_T, ARCADE_WINDOW_HALF, arcadeBayBounds, arcadeBays, arcadeFloorAt, arcadeOpenings, arcadeRearCuts, arcadeSink, arcadeWindowCut, arcadeWindowLeft, arcadesForBuildings, backRange, fitBuildingArcades, linkBacks, linkTop, type ArcadeEnds, type ArcadeLink, type ArcadeSpan } from './arcades';
import { LIP, soffitInset, cornerInset, frontEaves, frontLevels, joinedEave, hasCorniceReturn, CORNICE_D, CORNICE_H, CORNICE_CAP, profiledEdges, facadeLevels, UPPER_START } from './iprFacadeLevels';
import { BAY_W, bayCount, shopOpening, cladStyle, FACADE_HOUSES, facadeStyle, FLOOR_H, floorCount, hasRetailParter, iprPlainFacade, jointRises, lowFacadeShell, MARKET_HALL_PROFILE_CODE, PARTER_H, MIN_PORTAL_WALL, MIN_WINDOW_WALL, ORIEL_HOUSES, packFacade, packProfileRun, PAINTED_STYLE, packStreet, parterOpenings, snapFacade, streetRise, STYLE_FLAG, traditionalHall, wallRuns, wallRunStyle, WINDOW, PANEL_STYLE, withFacadePlinth } from './facade';
import { OPUKA_WALL } from './opukaWall';
import { PASSAGE_HALF, wallPassages, edgeParams, isCityWall, splitTriangle, WALL_STEP, WALL_STEP_LOD, wallOpenings, wallTop, type HeightFn } from './cityWalls';
import type { IprRoof } from './iprRoof';
import { EXACT_ROOFS, joinRoofFaces } from './iprRoofFaces';
import { roofNormal, type Wing } from './iprPanelCut';
import { upperWindows, type UpperFront, type WindowBand } from './iprStreetWindows';
import { FACADE_CUT, iprFacadeRise } from './iprFacadeBand';
import { addCastle, castleRounds, isCastle, writeCastle } from './castle/castleMesh';
import { addOrielPart } from './orielParts';
import { inCastleGrounds } from './castle/castlePlan';
import { NERUDOVA_COURT } from './iprLodGroups';
import { DORFLER, HERZOG, HERZOG_NEIGHBOUR, KOLOWRAT, KOLOWRAT_WING, TRZISTE, TRZISTE_WING, VACLAVSKE, VACLAVSKE_NEIGHBOUR, restoreIprLodSeams } from './iprLodSeams';
import { sharedPanels, shellEnd } from '../data/iprStable.mjs';
import { hasIprFill, IprWallEdges } from './iprWallMesh';
import { clippedIprRow, LOD_EAVE_BIAS, LOD_PALACE } from './iprEavesWindows';
import { projectShopPoint, SHOP_MAX_BAYS, SHOP_PACK_MIN, saskaStairFront, shopFrontOpenings, shopFrontsForRing } from './shopFrontPlan';

const ROOFS = ['#a35339', '#ae6041', '#974b36', '#b76848', '#894832', '#a05b40'];
const FLAT_ROOF = '#6f6d6a';
const FLAT_TAN = Math.tan(8 * Math.PI / 180);
/** krytina podle roof-colours.json; plochá střecha nemá tašky ani v červené, jen zašlý pás */
const SEEN_COVER = { red: 'tile', grey: 'metal', light: 'metal', green: 'copper' } as const;
/** šedá šikmá střecha rodinného domu bývá z eternitu nebo betonových tašek, ne z drážkovaného plechu */
const FAMILY_TYPES = new Set(['house', 'detached', 'semidetached_house', 'terrace', 'bungalow']);
const APEX_ROOFS = new Set(['pyramidal', 'spire', 'cone', 'dome', 'onion', 'round']);
const MODERN_TYPES = new Set(['industrial', 'warehouse', 'retail', 'commercial', 'office', 'garage', 'garages']);
/** kámen pro OSM části kostelů památek bez barvy v OSM (opěráky, kaple), místo náhodné omítky */
const CHURCH_STONE = '#bdb39c';
/** sanktusník a fiály kostela: tenká část nad zemí se špičatou střechou do této plochy půdorysu (m²) */
const TURRET_MAX_AREA = 12;
/** aFac.z barokního kostela = −(výška okapu + BAROQUE_FLAG): shader kreslí okna s půlkruhovým záklenkem po patrech */
export const BAROQUE_FLAG = 1000;
/** kratší stěny kostela bez oken (okno je 1,8 m široké po 6 m) */
const CHURCH_MIN_WALL = 4;
/**
 * Svatý Jan Křtitel Na prádle a svatý Josef: střechu i štít jim dává IPR. Náhradní podoba z OSM si nechává průčelní štít
 * jako dřív, měří se proti ní cena střechy IPR (nejvýš 2 000 trojúhelníků navíc, #550).
 */
const IPR_ROOF_CHURCHES = new Set([516195804, 651982787]);
/** opuka a pískovec věží bez barvy v OSM */
const TOWER_STONE = '#c3b190';

/** geometrie jako typovaná pole (transferable) */
export interface GeoArrays {
  /** Výplně Wiehlova domu náležejí této LOD0. Prázdné pole vrací původní okap. */
  wiehlJoins?: IprRoof['joins'];
  near?: NearRange[];
  far?: FarSlot[];
  strips?: BuildingStrip[];
  trimEnds?: boolean;
  detailStrips?: BuildingStrip[];
  /** Konec souvislého úseku odvrácených líců východního Tržiště (LOD0). */
  backFaceEnd?: number;
  backBands?: { y: number; end: number }[];
  backFaceBox?: import('./iprTrzisteStrips').Block;
  capLevels?: { y: number; end: number }[];
  flat?: FlatBox[];
  roofs?: RoofDetail[];
  position: Float32Array;
  normal: Float32Array;
  /** RGB 0–255 (normalizované) */
  color: Uint8Array;
  /** LOD0: (u, v, délka stěny, okap a styl); LOD1: (tx, tz, příznak slepé výplně IPR, 0). */
  extra: Float32Array;
  passageFacade?: { ranges: Uint16Array; cuts: Float32Array };
  index: Uint32Array | Uint16Array;
  /** obalová koule [cx, cy, cz, r] */
  sphere: [number, number, number, number];
  /** LOD0: dvojice (první vrchol, HOUSE_DRAWS losů podle čísla domu); platí až po vrchol další dvojice. Losuje se z nich výzdoba v Ultra. */
  houses?: number[];
  /** LOD0: trojice (první vrchol domu, první vrchol, konec) stěn nástaveb, tedy stupňů mezi střechami téhož domu. Ultra jim dává okna. */
  steps?: number[];
  /** LOD0 s korunními římsami: od tohoto indexu jsou na konci římsy (kreslí se jen zblízka, bez stínu) a obálka geometrie [x0, y0, z0, x1, y1, z1] */
  detail?: { start: number; box: number[] };
}

export interface NearRange {
  /** Rozsah vlastních vrcholů pro plynulé vytracení detailu podle úhlu záběru. */
  fade?: [number, number];
  /** Počet indexů na začátku detailu, které zblízka vrhají stín. */
  shadowCount?: number;
  x: number; y: number; z: number; start: number; count: number; /** `true` = jen v Ultra, `false` = jen v ostatních úrovních */ ultra?: boolean }
/** jednoduchá podoba portálu v těle domů a úseky indexu [začátek, počet], kde po seřazení do pásů leží */
export interface FarSlot { x: number; y: number; z: number; runs: [number, number][] }

export interface PlacedBuilding {
  flatTop?: boolean;
  /** [y, x0,z0,…,x3,z3] pro každou vymodelovanou korunní římsu. */
  ledges?: number[];
  balconies?: Balcony[];
  rec: BuildingRec;
  base: number;
  top: number;
  /** Pata stěn části nad zemí, která jinak visí nad šikmou střechou pod sebou, viz seatParts. */
  seat?: number;
  /** dům, ke kterému patří drobný díl (arkýř, pilířek), a příznak arkýře, viz orielParts.ts */
  host?: PlacedBuilding;
  oriel?: boolean;
  /** Pouze vykreslení. Kóta podlahy a kolizní top zůstávají z OSM/DMR. */
  iprRoof?: IprRoof;
  /** indexy hran vnějšího obrysu s provozovnou v přízemí (výlohy), viz markShopEdges */
  shopEdges?: Set<number>;
  /** Volný výhled na ulici pro výplně nad okapem IPR. */
  streetFront?: (edge: number) => boolean;
  /** Projekce všech POI v metrech od začátku příslušné hrany. */
  shopPoints?: Map<number, number[]>;
  /** Wall-run roots with a shop on a busy street. */
  shopFullRuns?: Set<number>;
  /** Ústí průchodů a zakrytá pole dvorních výloh. Nemění geometrii průchodu. */
  coveredPassages?: { edge: number; t0: number; t1: number }[];
  signPois?: Map<number, { x: number; z: number; k: string }[]>;
  /** Terén podél průčelí pro práh vstupu, nikoli výška nejnižšího rohu celého bloku. */
  streetHeight?: HeightFn;
  /** Sloupky střechy bez stěn, viz markCanopies. `null` = místo ní stojí přístřešek z mobiliáře. */
  canopyPosts?: number[][] | null;
  /** hladina u domů, které stojí ve vodě nebo na břehu (floodWalls.ts) */
  waterAt?: WaterAt;
  /** dno před stěnou, když ho výškopis nezná (koryto Čertovky, canal.ts) */
  bedAt?: HeightFn;
  /** hrana vnějšího obrysu s průčelním štítem nad okapem (měšťanský dům do ulice), viz markGableEdges */
  gableEdge?: number;
  /** hrana vnějšího obrysu s arkýřem v patrech, viz markGableEdges */
  orielEdge?: number;
  /** hrany vnějšího obrysu, před kterými nestojí jiný dům (korunní římsa), viz markFreeEdges */
  freeEdges?: Set<number>;
  corniceSoffits?: Map<number, number>;
  corniceBacks?: Map<number, IprRoof['joins']>;
  /** podloubí v přízemí (hrany vnějšího obrysu), viz markArcades */
  arcades?: ArcadeSpan[];
  passage?: PassagePlan;
  /** hradební zeď (world/cityWalls.ts): výška terénu pro korunu po úsecích a osy průchodů */
  wall?: { height: HeightFn; passages: ArrayLike<number>[] };
}

/** podloubí podle cest s příznakem `arc` (covered=arcade, poznámka „podloubí“), viz world/arcades.ts */
export function markArcades(placed: PlacedBuilding[], roads: { id?: number; p: ArrayLike<number>; w: number; arc?: 1; bp?: 1 }[]): void {
  const pas = roads.filter(isArcade);
  if (!pas.length) return;
  arcadesForBuildings(placed.map((b) => b.rec), pas, isChurchBuilding, roads.filter((r) => r.bp && !isArcade(r))).forEach((a, i) => { if (a.length) placed[i].arcades = a; });
}

/** POI s výlohou nebo vchodem do provozovny v přízemí */
const SHOP_KINDS = new Set(['shop', 'mall', 'restaurant', 'pub', 'bar', 'cafe', 'fast_food', 'food_court', 'bank', 'pharmacy']);
const SHOP_STREET_TYPES = new Set(['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'pedestrian']);
const SHOP_STREET_REACH = 14;
/** POI do této vzdálenosti od obrysu (m) patří budově (bod bývá u vchodu na chodníku) */
const SHOP_REACH = 4;

function segDist2(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  const ex = ax + dx * t - px, ez = az + dz * t - pz;
  return ex * ex + ez * ez;
}

/** Gap from a building edge to the nearest qualifying street, including road half-width. */
function crowdRoadGap(p: ArrayLike<number>, edge: number, roads: readonly { p: ArrayLike<number>; w: number; t?: string; crowded?: boolean }[]): number {
  const n = p.length / 2, next = (edge + 1) % n;
  const mx = (p[edge * 2] + p[next * 2]) * 0.5, mz = (p[edge * 2 + 1] + p[next * 2 + 1]) * 0.5;
  let nearest = Infinity;
  for (const road of roads) {
    if (!road.crowded || (road.t && !SHOP_STREET_TYPES.has(road.t))) continue;
    for (let k = 0; k + 3 < road.p.length; k += 2) {
      const gap = Math.max(0, Math.sqrt(segDist2(mx, mz, road.p[k], road.p[k + 1], road.p[k + 2], road.p[k + 3])) - road.w * 0.5);
      if (gap < nearest) nearest = gap;
    }
  }
  return nearest;
}

/** Vzdálenost k rovnoběžné ulici před lícem, pokud výhled nezakrývá jiný dům. */
export function frontageRoadGap(info: PlacedBuilding, edge: number, roads: readonly { p: ArrayLike<number>; w: number; t?: string; crowded?: boolean }[], placed: readonly PlacedBuilding[], boxes: readonly number[][], upper = false): number {
  const p = info.rec.p, next = (edge + 1) % (p.length / 2);
  const ax = p[edge * 2], az = p[edge * 2 + 1], bx = p[next * 2], bz = p[next * 2 + 1];
  const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
  if (!length) return Infinity;
  const sign = ringArea(p) > 0 ? 1 : -1, nx = sign * dz / length, nz = -sign * dx / length;
  const x = (ax + bx) / 2, z = (az + bz) / 2;
  // U pěších náměstí vede osa cesty až středem široké plochy.
  const limit = upper ? 24 : SHOP_STREET_REACH;
  const candidates: { gap: number; vx: number; vz: number; dist: number }[] = [];
  for (const road of roads) {
    if ((!upper && !road.crowded) || (road.t && !SHOP_STREET_TYPES.has(road.t))) continue;
    for (let k = 0; k + 3 < road.p.length; k += 2) {
      const reach = limit + road.w / 2;
      if (x < Math.min(road.p[k], road.p[k + 2]) - reach || x > Math.max(road.p[k], road.p[k + 2]) + reach ||
          z < Math.min(road.p[k + 1], road.p[k + 3]) - reach || z > Math.max(road.p[k + 1], road.p[k + 3]) + reach) continue;
      const rx = road.p[k + 2] - road.p[k], rz = road.p[k + 3] - road.p[k + 1], l2 = rx * rx + rz * rz;
      if (!l2 || Math.abs((dx * rx + dz * rz) / (length * Math.sqrt(l2))) < 0.5) continue;
      const t = Math.max(0, Math.min(1, ((x - road.p[k]) * rx + (z - road.p[k + 1]) * rz) / l2));
      const vx = road.p[k] + t * rx - x, vz = road.p[k + 1] + t * rz - z;
      if (vx * nx + vz * nz <= 0.1) continue;
      const dist = Math.hypot(vx, vz), gap = Math.max(0, dist - road.w / 2);
      if (gap <= limit && (!upper || vx * nx + vz * nz > 0.9 * dist)) candidates.push({ gap, vx, vz, dist });
    }
  }
  candidates.sort((a, b) => a.gap - b.gap);
  for (const { gap, vx, vz, dist } of candidates) {
      const endX = x + vx * gap / dist, endZ = z + vz * gap / dist;
      const tx = endX - x, tz = endZ - z;
      const obscured = placed.some((other, index) => {
        if (other === info) return false;
        const box = boxes[index];
        if (Math.max(x, endX, x + nx * 0.05) < box[0] || Math.min(x, endX, x + nx * 0.05) > box[1] ||
            Math.max(z, endZ, z + nz * 0.05) < box[2] || Math.min(z, endZ, z + nz * 0.05) > box[3]) return false;
        const ring = other.rec.p;
        if (pointInRing(x + nx * 0.05, z + nz * 0.05, ring)) return true;
        for (let j = 0; j < ring.length; j += 2) {
          const k = (j + 2) % ring.length, ex = ring[k] - ring[j], ez = ring[k + 1] - ring[j + 1];
          const det = tx * ez - tz * ex;
          if (Math.abs(det) < 1e-9) continue;
          const qx = ring[j] - x, qz = ring[j + 1] - z;
          const along = (qx * ez - qz * ex) / det, across = (qx * tz - qz * tx) / det;
          if (along > 0.001 && along < 1 && across >= 0 && across <= 1) return true;
        }
        return false;
      });
      if (!obscured) return gap;
  }
  return Infinity;
}

// Dva překryté obrysy mohou mít stejný uliční líc. Náhradní výlohy
// spoj s už obsazeným lícem, jinak coplanarWalls jeden parter odřízne.
function mergeShopFronts(placed: PlacedBuilding[], replacements: Map<PlacedBuilding, Set<number>>): void {
  const fronts = placed.filter(b => b.shopPoints?.size);
  const tolerance = 0.03; // shodně s CLOSE v coplanarWalls
  for (const [source, edges] of replacements) for (const edge of edges) {
    const p = source.rec.p, a = 2 * edge, b = (a + 2) % p.length;
    const dx = p[b] - p[a], dz = p[b + 1] - p[a + 1], length = Math.hypot(dx, dz);
    const side = Math.sign(ringArea(p));
    outer: for (const target of fronts) {
      if (target === source || !target.shopPoints?.size) continue;
      const q = target.rec.p;
      for (const [e, points] of target.shopPoints) {
        const c = 2 * e, d = (c + 2) % q.length;
        if (segDist2(p[a], p[a + 1], q[c], q[c + 1], q[d], q[d + 1]) > tolerance ** 2 ||
            segDist2(p[b], p[b + 1], q[c], q[c + 1], q[d], q[d + 1]) > tolerance ** 2) continue;
        const vx = q[d] - q[c], vz = q[d + 1] - q[c + 1];
        if (side * Math.sign(ringArea(q)) * (dx * vx + dz * vz) <= 0) continue;
        for (const u of source.shopPoints!.get(edge)!) {
          points.push(projectShopPoint(p[a] - q[c] + dx * u / length, p[a + 1] - q[c + 1] + dz * u / length, vx, vz));
        }
        const signs = source.signPois?.get(edge);
        if (signs && target.rec.id !== LAZANSKY && target.rec.id !== WIEHL && target.rec.id !== SMETANA) {
          const labels = target.signPois ??= new Map();
          labels.set(e, [...(labels.get(e) ?? []), ...signs]);
        }
        source.signPois?.delete(edge);
        source.shopEdges!.delete(edge);
        source.shopPoints!.delete(edge);
        if (!source.signPois?.size) source.signPois = undefined;
        if (!source.shopEdges!.size) source.shopEdges = undefined;
        if (!source.shopPoints!.size) source.shopPoints = undefined;
        break outer;
      }
    }
  }
}

/**
 * Ground floor: OSM businesses get a shopfront on the nearest exposed wall; on a busy street the commercial frontage expands
 * across the whole wall run. Other ground floors keep their residential entrance and windows. OSM names never reach signs.
 * If multiple buildings share a wall within SHOP_REACH, prefer the footprint containing the POI, otherwise the nearest.
 */
export function markShopEdges(
  placed: PlacedBuilding[], pois: { x: number; z: number; k: string }[], passages: ArrayLike<number>[] = [],
  roads: readonly { p: ArrayLike<number>; w: number; t?: string; crowded?: boolean; bridge?: 1; tunnel?: 1 }[] = [],
  grid = buildingGrid(placed),
): void {
  const r2 = SHOP_REACH * SHOP_REACH;
  const shops = pois.filter((p) => SHOP_KINDS.has(p.k));
  const { boxes } = grid;
  const replacements = new Map<PlacedBuilding, Set<number>>();
  const noFront = new Map<PlacedBuilding, { bi: number; edge: number; poi: typeof shops[number]; inside: boolean }[]>();
  // Společné zdi se v OSM míjejí i o decimetry. Ověřit místo před
  // výlohou stejně jako u římsy, ale pouze proti sousedům v přízemí.
  let streets: typeof roads | undefined;
  const blocked = (bi: number, edge: number, x: number, z: number) => {
    const p = placed[bi].rec.p, a = edge * 2, b = (a + 2) % p.length;
    const dx = p[b] - p[a], dz = p[b + 1] - p[a + 1], len = Math.hypot(dx, dz);
    if (!len) return true;
    const t = projectShopPoint(x - p[a], z - p[a + 1], dx, dz) / len;
    const offset = Math.sign(ringArea(p)) * 0.6 / len;
    return grid.inOther(p[a] + dx * t + dz * offset, p[a + 1] + dz * t - dx * offset, bi, true);
  };
  for (const poi of shops) {
    let best: PlacedBuilding | null = null, bestIndex = -1, bestEdge = -1, bestD = Infinity;
    for (let bi = 0; bi < placed.length; bi++) {
      const info = placed[bi], bb = boxes[bi];
      if (poi.x < bb[0] - SHOP_REACH || poi.x > bb[1] + SHOP_REACH || poi.z < bb[2] - SHOP_REACH || poi.z > bb[3] + SHOP_REACH) continue;
      const p = info.rec.p, n = p.length / 2;
      if (n < 3 || (info.rec.minH ?? 0) > 0 || isOpenCanopy(info.rec)) continue;
      const inside = pointInRing(poi.x, poi.z, p);
      if (inside && info.rec.holes?.some(h => pointInRing(poi.x, poi.z, h))) continue;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const d = segDist2(poi.x, poi.z, p[i * 2], p[i * 2 + 1], p[j * 2], p[j * 2 + 1]);
        if (!inside && d > r2) continue;
        // bod uvnitř obrysu má přednost před sousední budovou, ke které má blíž
        const score = inside ? d - 1e6 : d;
        if (score < bestD) { bestD = score; best = info; bestIndex = bi; bestEdge = i; }
      }
    }
    if (best && !inCastleGrounds(poi.x, poi.z)) {
      if (squareEdge(best.rec.id, bestEdge)) continue;
      if (best.rec.id === BURGRAVE) continue; // Vlastní průčelí purkrabství nemá výlohy.
      const redirected = blocked(bestIndex, bestEdge, poi.x, poi.z);
      if (redirected) {
        // Vlastník je už daný. Náhradní výloha může vést i do klidné ulice.
        streets ??= roads.filter(r => !r.bridge && !r.tunnel).map(r => ({ ...r, crowded: true }));
        const p = best.rec.p;
        let nearest = Infinity;
        const original = bestEdge;
        bestEdge = -1;
        for (let a = 0; a < p.length; a += 2) {
          const b = (a + 2) % p.length;
          const d = segDist2(poi.x, poi.z, p[a], p[a + 1], p[b], p[b + 1]);
          if (d >= nearest || (bestD >= 0 && d > r2) || Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1]) < MIN_PORTAL_WALL) continue;
          if (blocked(bestIndex, a / 2, poi.x, poi.z) || !Number.isFinite(frontageRoadGap(best, a / 2, streets, placed, boxes))) continue;
          nearest = d;
          bestEdge = a / 2;
        }
        if (bestEdge < 0) {
          const pending = noFront.get(best) ?? [];
          pending.push({ bi: bestIndex, edge: original, poi, inside: bestD < 0 });
          noFront.set(best, pending);
          continue;
        }
        if (bestD >= 0) bestD = nearest;
      }
      // A mapped opening replaces the inferred shopfront, its light and its sign; the POI remains with its real venue.
      const p = best.rec.p, a = bestEdge * 2, b = (a + 2) % p.length;
      if (squareEdge(best.rec.id, bestEdge) || surveyedFacade(best.rec.id, p[a], p[a + 1], p[b], p[b + 1]) ||
          surveyedCornerCode(modernFacadeProfile(best.rec.id)?.code ?? 0, true, p[a], p[a + 1], p[b], p[b + 1])) continue;
      if (redirected) {
        const moved = replacements.get(best) ?? new Set<number>();
        moved.add(bestEdge);
        replacements.set(best, moved);
      }
      (best.shopEdges ??= new Set()).add(bestEdge);
      const along = projectShopPoint(poi.x - p[a], poi.z - p[a + 1], p[b] - p[a], p[b + 1] - p[a + 1]);
      const points = best.shopPoints ??= new Map();
      const local = points.get(bestEdge) ?? [];
      local.push(along);
      points.set(bestEdge, local);
      if (best.rec.id === LAZANSKY || best.rec.id === WIEHL || best.rec.id === SMETANA) continue; // Zachovat světlo na chodníku, vynechat jen štít a další markýzy.
      // Unlike shopfronts, do not place a category sign from proximity alone across the street.
      const edgeGap = crowdRoadGap(p, bestEdge, roads);
      if (bestD < 0.01 || (bestD <= 1.5 * 1.5 && edgeGap <= SHOP_STREET_REACH)) {
        const labels = best.signPois ??= new Map();
        const own = labels.get(bestEdge);
        if (own) own.push(poi); else labels.set(bestEdge, [poi]);
      }
    }
  }

  if (replacements.size) mergeShopFronts(placed, replacements);

  // A small `building=retail` footprint identifies the use even without an OSM shop POI.
  // Put one entrance on its road-facing long wall; large halls keep their separate hall profile.
  if (roads.length) for (const info of placed) {
    const { rec } = info, area = Math.abs(ringArea(rec.p));
    if (!hasRetailParter(rec, area) || noFront.has(info) || replacements.has(info) || info.shopPoints?.size || inCastleGrounds(rec.p[0], rec.p[1])) continue;
    const p = rec.p, n = p.length / 2;
    let edge = -1, best = Infinity;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < MIN_PORTAL_WALL) continue;
      const mx = (ax + bx) * 0.5, mz = (az + bz) * 0.5;
      let roadDist = Infinity;
      for (const road of roads) for (let k = 0; k + 3 < road.p.length; k += 2) {
        const d = Math.max(0, Math.sqrt(segDist2(mx, mz, road.p[k], road.p[k + 1], road.p[k + 2], road.p[k + 3])) - road.w * 0.5);
        if (d < roadDist) roadDist = d;
      }
      // Prefer the nearest road, then a broad frontage when two sides are equally close.
      const score = roadDist - Math.min(30, len) * 0.01;
      if (score < best) { best = score; edge = i; }
    }
    if (edge < 0 || best > 16) continue;
    const a = edge * 2, b = ((edge + 1) % n) * 2;
    const length = Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1]);
    (info.shopEdges ??= new Set()).add(edge);
    (info.shopPoints ??= new Map()).set(edge, [length * 0.5]);
  }

  // Výkladce podél Rytířské a na obou uličních křídlech Koruny. Dvorní stranu ani boční zdi do prodejní fronty nezahrnovat.
  for (const info of placed) if (info.rec.id === KORUNA || marketFront(info.rec)) {
    const p = info.rec.p, runs = wallRuns(p);
    for (let i = 0; i < p.length / 2; i++) {
      const j = (i + 1) % (p.length / 2);
      if (runs.start[i] || runs.len[i] < 5) continue;
      if (info.rec.id === KORUNA ? i < 17 || i > 24 : Math.max(p[i*2] + p[i*2+1], p[j*2] + p[j*2+1]) > 376) continue;
      (info.shopFullRuns ??= new Set()).add(i);
      (info.shopEdges ??= new Set()).add(i);
      (info.shopPoints ??= new Map()).set(i, info.shopPoints?.get(i) ?? [0.5 * Math.hypot(p[i*2] - p[j*2], p[i*2+1] - p[j*2+1])]);
    }
  }

  // A POI confirms a business but does not mean the rest of the frontage should remain residential.
  // On a busy pedestrian street, open the whole commercial wall run, not only two windows around the point.
  // Never apply this fallback to office, hall, panel or documented facade styles.
  if (roads.length) for (const info of placed) {
    const { rec } = info;
    if (!info.shopPoints?.size || FACADE_HOUSES.has(rec.id) || isHiddenBuilding(rec) || rec.minH ||
        ['warehouse', 'industrial', 'hangar'].includes(rec.t ?? '') ||
        (rec.holes?.length ?? 0) > 0) continue;
    const area = Math.abs(ringArea(rec.p));
    const kind = classifyBuilding(rec, area);
    if (kind === 'office' || kind === 'hall' || kind === 'panel') continue;
    const p = rec.p, n = p.length / 2, runs = wallRuns(p);
    const candidates: { edge: number; score: number }[] = [];
    for (let edge = 0; edge < n; edge++) {
      const next = (edge + 1) % n, ax = p[edge * 2], az = p[edge * 2 + 1], bx = p[next * 2], bz = p[next * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < MIN_PORTAL_WALL) continue;
      const nearest = frontageRoadGap(info, edge, roads, placed, boxes);
      if (nearest <= SHOP_STREET_REACH) candidates.push({ edge, score: nearest - Math.min(30, len) * 0.01 });
    }
    if (!candidates.length) continue;
    candidates.sort((a, b) => a.score - b.score);
    // Only contiguous busy frontages qualify: a corner building may open onto both commercial streets,
    // but the inner block or courtyard side stays closed.
    const best = candidates[0].score;
    for (const { edge, score } of candidates) {
      if (score > best + 1.25) continue;
      let root = edge;
      while (runs.start[root] > 0) root = (root + n - 1) % n;
      (info.shopFullRuns ??= new Set()).add(root);
      let current = root;
      do {
        (info.shopEdges ??= new Set()).add(current);
        current = (current + 1) % n;
      } while (current !== root && runs.start[current] > 0);
    }
  }

  // Když celý dům zůstal bez výlohy, hledej ve dvoře nebo pasáži jedno
  // skutečně volné pole pro vstup. Zbývající volná pole vyplní planShopFront.
  for (const [info, pending] of noFront) {
    if (replacements.has(info) || info.shopPoints?.size) continue;
    const p = info.rec.p, runs = wallRuns(p), bi = pending[0].bi;
    const mouths = wallPassages(p, passages), offset = Math.sign(ringArea(p)) * 0.6;
    let best: { edge: number; u: number; d: number; same: boolean } | undefined;
    const covered: NonNullable<PlacedBuilding['coveredPassages']> = [];
    for (let edge = 0; edge < p.length / 2; edge++) {
      const a = edge * 2, b = (a + 2) % p.length;
      const dx = p[b] - p[a], dz = p[b + 1] - p[a + 1], len = Math.hypot(dx, dz);
      const run = snapFacade(runs.len[edge]), start = runs.start[edge];
      if (!len || run < MIN_PORTAL_WALL || surveyedCornerCode(modernFacadeProfile(info.rec.id)?.code ?? 0, true, p[a], p[a + 1], p[b], p[b + 1])) continue;
      const count = Math.min(SHOP_MAX_BAYS, bayCount(run)), bay = run / count;
      for (let k = 0; k < count; k++) {
        const u = (k + 0.5) * bay - start;
        if (u < 0 || u >= len) continue;
        const { u0, u1 } = shopOpening(u, bay, false, false, k === 0 || k === count - 1);
        const steps = Math.ceil((u1 - u0) / 0.25);
        let clear = u0 >= 0 && u1 <= len;
        for (let j = 0; clear && j <= steps; j++) {
          const t = (u0 + (u1 - u0) * j / steps) / len;
          const x = p[a] + dx * t + dz * offset / len, z = p[a + 1] + dz * t - dx * offset / len;
          clear = !grid.inOther(x, z, bi, true) && !pointInRing(x, z, p);
        }
        if (!clear) {
          // Stačí označit osu, plán pak uzavře právě toto pole.
          covered.push({ edge, t0: u, t1: u });
          continue;
        }
        if (mouths.some(m => m.edges.some((e, i) => e === edge && Math.abs(m.at[i] - u) < bay / 2 + PASSAGE_HALF))) continue;
        for (const { edge: original, poi, inside } of pending) {
          const d = (p[a] + dx * u / len - poi.x) ** 2 + (p[a + 1] + dz * u / len - poi.z) ** 2;
          const same = edge === original;
          if ((!same || !inside) && d > r2) continue;
          if (!best || (same && !best.same) || (same === best.same && d < best.d)) best = { edge, u, d, same };
        }
      }
    }
    if (!best) continue;
    info.shopEdges = new Set([best.edge]);
    info.shopPoints = new Map([[best.edge, [best.u]]]);
    info.coveredPassages = covered;
  }

  if (passages.length) for (const b of placed) if (b.shopPoints) {
    (b.coveredPassages ??= []).push(...wallPassages(b.rec.p, passages).flatMap(({ edges, at }) =>
      edges.map((edge, i) => ({ edge, t0: at[i] - PASSAGE_HALF, t1: at[i] + PASSAGE_HALF }))));
  }
}

/** historické centrum (Staré Město, Malá Strana, Josefov): poloměr od Staroměstského náměstí (m) */
export const GABLE_CORE_R = 1400;
/** šířka průčelí měšťanského domu se štítem (m); paláce a nárožní bloky jsou širší */
const GABLE_MIN_W = 5, GABLE_MAX_W = 16;
/** sonda před průčelím do této vzdálenosti od osy cesty (minus polovina šířky) = dům stojí do ulice */
const GABLE_ROAD_REACH = 25;
/** Šířka ulice (m) při volbě průčelí podle třídy: vozovka zúžená podle domů a obrubníků nesmí prohrát s průchodem do dvora; ulička pod 3 m platí jako průchod. */
const GABLE_STREET_W: Readonly<Record<string, number>> = { primary: 12, secondary: 10, tertiary: 8, unclassified: 6, residential: 6.5, living_street: 5.5, service: 4 };
/** podíl domů se štítem (Staroměstské náměstí a Mostecká: zhruba polovina průčelí; víc by ubralo rezervu trojúhelníků) */
const GABLE_SHARE = 0.5;
/** podíl domů v historickém centru s arkýřem (bez podloubí na téže hraně) */
const ORIEL_SHARE = 0.12;
/** Domy s vysokými podlažími: výška patra v metrech. Obecné členění po 3,3 m by kreslilo víc řad.
 *  7645354: Profesní dům na Malostranském náměstí má k horní části náměstí čtyři řady (fotografie u FACADE_HOUSES). */
const TALL_STOREYS: ReadonlyMap<number, number> = new Map([[7645354, 5.5]]);
const GOETHE_BANK = 530531763;
const MASARYK_6 = 28787777;
// Členité domy, jejichž hřeben musí zůstat čitelný z nábřeží i v LOD1.
const CENTRE_RIDGE_LOD = new Set([28787243, 28787245, 28787776, MASARYK_6, 28787778]);
// Počty uličních řad včetně přízemí, doložené fotografiemi k zaměřeným korunám.
const CENTRE_FACADE_ROWS: ReadonlyMap<number, number> = new Map([
  [31542988, 5], // Krakovská 1338/10, další řada je už v mansardě
  [489860976, 4], // škola ve Vojtěšské, nad soklem
  [173673083, 5], // Štupartská 599/4
  [GOETHE_BANK, 5], // Na Struze 224/2, nad soklem
  [491284270, 4], [491284267, 4], [491284268, 4], [491284269, 4], // UPM, sokl a tři vysoké řady
  [MASARYK_6, 6], // Masarykovo nábřeží 2016/6
  // Právnická fakulta: po zvýšení kóty rozložit původní řady do vyššího pláště.
  [67239, 4], [497192163, 4], [497192164, 3],
]);
/** Obdélníky [x0, z0, x1, z1], kde u téhož domu parter nemá okna ani portály: za modrým domkem na východní straně
 *  by nad jeho střechou vyčníval oblouk dveří. */
const BLIND_PARTERS: ReadonlyMap<number, readonly [number, number, number, number]> = new Map([[7645354, [-1264, -82, -1258, -73]]]);
/** o tolik výš než počátek řad leží chodník, aby z parteru vykukovaly jen vršky portálů */
const BURIED_PARTER = 3;

/** úsek [t0, t1] hrany (podíly 0–1) uvnitř obdélníku, nebo null */
function insideBox(ax: number, az: number, bx: number, bz: number, [x0, z0, x1, z1]: readonly [number, number, number, number]): [number, number] | null {
  let t0 = 0, t1 = 1;
  for (const [a, d, lo, hi] of [[ax, bx - ax, x0, x1], [az, bz - az, z0, z1]]) {
    if (Math.abs(d) < 1e-9) { if (a < lo || a > hi) return null; continue; }
    const u = (lo - a) / d, v = (hi - a) / d;
    t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
  }
  return t1 > t0 ? [t0, t1] : null;
}
/** Schierův dům na Staroměstském náměstí: na fotografii průčelí losovaný arkýř vedle portálu není */
const NO_ORIEL = 34113021;
const GRID = 32;

/** budovy dlaždice v mřížce GRID: stojí bod v jiné budově než `self`? Budovy podle `skip` se nepočítají. */
export function buildingGrid(placed: PlacedBuilding[], skip?: (info: PlacedBuilding) => boolean): { boxes: number[][]; inOther: (x: number, z: number, self: number, groundOnly?: boolean) => boolean } {
  const boxes = placed.map(({ rec: { p } }) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let k = 0; k < p.length; k += 2) { x0 = Math.min(x0, p[k]); x1 = Math.max(x1, p[k]); z0 = Math.min(z0, p[k + 1]); z1 = Math.max(z1, p[k + 1]); }
    return [x0, x1, z0, z1];
  });
  const grid = new Map<number, number[]>();
  boxes.forEach((bb, bi) => {
    if (skip?.(placed[bi])) return;
    for (let gx = Math.floor(bb[0] / GRID); gx <= Math.floor(bb[1] / GRID); gx++)
      for (let gz = Math.floor(bb[2] / GRID); gz <= Math.floor(bb[3] / GRID); gz++) {
        const key = gx * 100003 + gz;
        let a = grid.get(key);
        if (!a) grid.set(key, (a = []));
        a.push(bi);
      }
  });
  const inOther = (x: number, z: number, self: number, groundOnly = false) => {
    for (const bi of grid.get(Math.floor(x / GRID) * 100003 + Math.floor(z / GRID)) ?? []) {
      if (bi === self) continue;
      const bb = boxes[bi];
      if (x < bb[0] || x > bb[1] || z < bb[2] || z > bb[3]) continue;
      const o = placed[bi].rec;
      if (groundOnly && ((o.minH ?? 0) > 0 || isOpenCanopy(o))) continue;
      if (pointInRing(x, z, o.p) && !(o.holes ?? []).some((h) => pointInRing(x, z, h))) return true;
    }
    return false;
  };
  return { boxes, inOther };
}

/**
 * Hrany s korunní římsou: zděné domy se štukem (facadeStyle), hrana aspoň 1 m a 0,6 m před jejím středem i čtvrtinami
 * nestojí jiný dům. Římsa na společné zdi by trčela sousedovi ze střechy.
 */
export function markFreeEdges(placed: PlacedBuilding[], grid = buildingGrid(placed)): void {
  placed.forEach((info, bi) => {
    const { rec } = info;
    const st = buildingStyle(rec), shape = st.roofShape;
    if (rec.t === 'balcony') {
      info.balconies = mappedBalconies(rec, info.base);
      return;
    }
    if (st.kind === 'panel' && !rec.minH && shape === 'flat') {
      info.balconies = panelBalconies(rec, info.base, (x, z) => !grid.inOther(x, z, bi), info.top - info.base);
    }
    if (shape === 'flat' || isChurchBuilding(rec) || !facadeStyle(rec, shape)) return;
    const p = rec.p, n = p.length / 2, sg = ringArea(p) > 0 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = p[i * 2], az = p[i * 2 + 1], dx = p[j * 2] - ax, dz = p[j * 2 + 1] - az;
      const len = Math.hypot(dx, dz);
      if (len < 1) continue;
      const ox = (sg * dz / len) * 0.6, oz = (-sg * dx / len) * 0.6;
      if ([0.25, 0.5, 0.75].every((t) => !grid.inOther(ax + dx * t + ox, az + dz * t + oz, bi))) (info.freeEdges ??= new Set()).add(i);
    }
  });
}

/**
 * Části nad zemí (`min_height`) stojí v OSM na vodorovné rovině. Nad jehlanovou střechou pod sebou by u okrajů visely ve
 * vzduchu (osmiboký nástavec věže sv. Štěpána), proto se jejich stěny protáhnou až ke krytině.
 */
export function seatParts(placed: PlacedBuilding[]): void {
  const cones: { info: PlacedBuilding; cx: number; cz: number; eave: number }[] = [];
  const middle = (p: ArrayLike<number>): [number, number] => {
    let x = 0, z = 0;
    for (let i = 0; i < p.length; i += 2) { x += p[i]; z += p[i + 1]; }
    return [x * 2 / p.length, z * 2 / p.length];
  };
  const parts = placed.filter(({ rec }) => (rec.minH ?? 0) > 0 && !isHiddenBuilding(rec));
  if (!parts.length) return;
  for (const info of placed) {
    const { rec } = info, st = buildingStyle(rec);
    if (info.iprRoof || rec.holes?.length || !APEX_ROOFS.has(st.roofShape) || isHiddenBuilding(rec)) continue;
    let roofH = facadeRoofHeight(rec, st);
    if (rec.minH) roofH = raisedRoofHeight(rec, st.roofShape, roofH, info.top - info.base - rec.minH);
    const [cx, cz] = middle(rec.p);
    cones.push({ info, cx, cz, eave: info.top - roofH });
  }
  for (const part of parts) {
    const p = part.rec.p, foot = part.base + part.rec.minH!, [mx, mz] = middle(p);
    for (const { info, cx, cz, eave } of cones) {
      if (info === part || foot <= eave || foot > info.top + 1 || !pointInRing(mx, mz, info.rec.p)) continue;
      let low = foot;
      for (let i = 0; i < p.length; i += 2) low = Math.min(low, coneHeight(info.rec.p, cx, cz, eave, info.top, p[i], p[i + 1]));
      if (low < foot - 0.05) part.seat = Math.min(part.seat ?? Infinity, low - 0.1);
    }
  }
}

/** Jehlanová část, kterou OSM vede jako střechu (`building:part=roof`): špička věže, celá z krytiny a beze stěn (sv. Štěpán, sv. Tomáš). */
const isSpire = (rec: BuildingRec, roofShape: string): boolean => rec.t === 'roof' && (rec.minH ?? 0) > 0 && roofShape === 'pyramidal' && !rec.holes?.length;

/** Střecha části nad zemí (ochoz věže 41–44 m): nejvýš do půlky výšky části, jinak by okap klesl pod spodek; špička po celé výšce. */
function raisedRoofHeight(rec: BuildingRec, roofShape: string, roofH: number, height: number): number {
  return isSpire(rec, roofShape) ? height : Math.min(roofH, height * 0.5);
}

/** výška jehlanové střechy (apexRoof) v bodě; mimo obrys okap */
function coneHeight(p: ArrayLike<number>, cx: number, cz: number, eave: number, top: number, x: number, z: number): number {
  const dx = x - cx, dz = z - cz;
  let far = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const ex = p[i] - p[j], ez = p[i + 1] - p[j + 1], det = dx * ez - dz * ex;
    if (Math.abs(det) < 1e-9) continue;
    const ox = p[j] - cx, oz = p[j + 1] - cz, t = (ox * ez - oz * ex) / det, s = (ox * dz - oz * dx) / det;
    if (t > 0 && s >= -1e-6 && s <= 1 + 1e-6) far = Math.max(far, 1 / t);
  }
  return top - (top - eave) * Math.min(1, far);
}

/**
 * Průčelní štíty (fotografie Staroměstského náměstí, Celetné a Mostecké): u úzkých domů se šikmou střechou
 * v historickém centru vybere hranu průčelí, tj. hranu 5–16 m, před kterou je volno (sondy 2,5 a 6 m před stěnou
 * nejsou v jiné budově ani v domě samém) a nejblíž cesta. Boční stěny řadových domů sousedí s vedlejším domem,
 * dvorní nemají cestu. Vybere se jen část domů (hash id), aby se štíty střídaly s okapovými průčelími. Stejná hrana
 * nese arkýř (menší část domů a ORIEL_HOUSES).
 */
export function markGableEdges(placed: PlacedBuilding[], roads: { p: ArrayLike<number>; w: number; t?: string; tunnel?: 1; bridge?: 1 }[], grid?: ReturnType<typeof buildingGrid>): void {
  // levné podmínky napřed: dlaždice mimo centrum skončí bez stavby mřížek
  const cand: { bi: number; gable: boolean; oriel: boolean }[] = [];
  placed.forEach(({ rec }, bi) => {
    const p = rec.p;
    if ((rec.minH ?? 0) > 0 || rec.h < 8 || rec.h > 30 || Math.hypot(p[0], p[1]) > GABLE_CORE_R || isChurchBuilding(rec)) return;
    // valbová i sedlová (z OSM nebo výchozí): hra obě kreslí jako valbu, štít zakryje průčelní stranu
    const shape = buildingStyle(rec).roofShape;
    if (shape !== 'hipped' && shape !== 'gabled') return;
    const gable = hash01(rec.id * 3 + 11) <= GABLE_SHARE;
    const oriel = ORIEL_HOUSES.has(rec.id) || (rec.id !== WIEHL && rec.id !== SMETANA && rec.id !== NO_ORIEL && !TALL_STOREYS.has(rec.id) && rec.h >= 12 && hash01(rec.id * 11 + 2) <= ORIEL_SHARE && facadeStyle(rec, shape) > 0);
    if (gable || oriel) cand.push({ bi, gable, oriel });
  });
  if (!cand.length) return;
  const cell = (x: number, z: number) => Math.floor(x / GRID) * 100003 + Math.floor(z / GRID);
  const segGrid = new Map<number, number[]>(); // [ax, az, bx, bz, hw]...
  for (const r of roads) {
    if (r.tunnel || r.bridge) continue;
    const p = r.p, half = (r.w >= 3 && GABLE_STREET_W[r.t ?? ''] || r.w) / 2;
    for (let k = 0; k + 3 < p.length; k += 2) {
      const ax = p[k], az = p[k + 1], bx = p[k + 2], bz = p[k + 3];
      const x0 = Math.floor((Math.min(ax, bx) - GABLE_ROAD_REACH) / GRID), x1 = Math.floor((Math.max(ax, bx) + GABLE_ROAD_REACH) / GRID);
      const z0 = Math.floor((Math.min(az, bz) - GABLE_ROAD_REACH) / GRID), z1 = Math.floor((Math.max(az, bz) + GABLE_ROAD_REACH) / GRID);
      for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
        const key = gx * 100003 + gz;
        let a = segGrid.get(key);
        if (!a) segGrid.set(key, (a = []));
        a.push(ax, az, bx, bz, half);
      }
    }
  }
  if (!segGrid.size) return;
  const { inOther } = grid ?? buildingGrid(placed);
  const roadDist = (x: number, z: number) => {
    let best = Infinity;
    const a = segGrid.get(cell(x, z));
    if (a) for (let k = 0; k < a.length; k += 5) best = Math.min(best, Math.sqrt(segDist2(x, z, a[k], a[k + 1], a[k + 2], a[k + 3])) - a[k + 4]);
    return best;
  };
  for (const { bi, gable, oriel } of cand) {
    const info = placed[bi], rec = info.rec;
    const p = rec.p, n = p.length / 2;
    const ccw = ringArea(p) > 0;
    let best = -1, bestD = GABLE_ROAD_REACH;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < GABLE_MIN_W || len > GABLE_MAX_W) continue;
      let nx = (bz - az) / len, nz = -(bx - ax) / len;
      if (!ccw) { nx = -nx; nz = -nz; }
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      let free = true;
      for (const d of [2.5, 6]) {
        const x = mx + nx * d, z = mz + nz * d;
        if (pointInRing(x, z, p) || inOther(x, z, bi)) { free = false; break; }
      }
      if (!free) continue;
      const d = roadDist(mx + nx * 2.5, mz + nz * 2.5);
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best >= 0 && gable) info.gableEdge = best;
    if (best >= 0 && oriel) info.orielEdge = best;
  }
}

/**
 * Obrysy štítů (podíl šířky s ∈ ⟨0; 0,5⟩, podíl výšky h), druhá polovina zrcadlově: barokní s volutami,
 * renesanční stupňovitý a prostý trojúhelníkový (štít sedlové střechy, Malá Strana).
 */
const GABLE_PROFILES: [number, number][][] = [
  [[0, 0.12], [0.1, 0.12], [0.16, 0.36], [0.28, 0.5], [0.36, 0.8], [0.5, 1]],
  [[0, 0.12], [0.12, 0.12], [0.12, 0.42], [0.24, 0.42], [0.24, 0.72], [0.36, 0.72], [0.36, 1], [0.5, 1]],
  [[0, 0.06], [0.06, 0.06], [0.5, 1]],
];
const GABLE_T = 0.4;

/** průčelní štít nad okapem na hraně a→b (vnější normála n): přední a zadní stěna, horní hrana a boky */
function addGable(gb: Builder, ax: number, az: number, bx: number, bz: number, nx: number, nz: number, eave: number, H: number, variant: number, facade: Color, base: number, style: number): void {
  const half = GABLE_PROFILES[variant % GABLE_PROFILES.length];
  const prof: [number, number][] = [...half, ...half.slice(0, -1).reverse().map(([s, h]) => [1 - s, h] as [number, number])];
  const L = Math.hypot(bx - ax, bz - az);
  const ex = (bx - ax) / L, ez = (bz - az) / L;
  const at = (s: number, back: boolean): [number, number] => [ax + (bx - ax) * s - (back ? nx * GABLE_T : 0), az + (bz - az) * s - (back ? nz * GABLE_T : 0)];
  // stěny štítu: lichoběžníky mezi sousedními body obrysu od okapu; líc má v ose jedno okno podkroví (GABLE_STYLE),
  // rub je bez oken
  for (const back of [false, true]) {
    gb.setColor(back ? tmpG.copy(facade).multiplyScalar(0.88) : facade);
    const sx = back ? -nx : nx, sz = back ? -nz : nz;
    const w = back ? 0 : snapFacade(L), st = back ? 0 : packFacade(eave - base, style, true);
    for (let k = 0; k + 1 < prof.length; k++) {
      const [s0, h0] = prof[k], [s1, h1] = prof[k + 1];
      if (s1 - s0 < 1e-4) continue;
      const [x0, z0] = at(s0, back), [x1, z1] = at(s1, back);
      const v0 = eave - base;
      const a = gb.vert(x0, eave, z0, sx, 0, sz, s0 * L, v0, w, st);
      const b = gb.vert(x1, eave, z1, sx, 0, sz, s1 * L, v0, w, st);
      const c = gb.vert(x1, eave + h1 * H, z1, sx, 0, sz, s1 * L, v0 + h1 * H, w, st);
      const d = gb.vert(x0, eave + h0 * H, z0, sx, 0, sz, s0 * L, v0 + h0 * H, w, st);
      facingQuad(gb, a, b, c, d, sx, 0, sz);
    }
  }
  // horní hrana a boky: světlá štuková římsa
  gb.setColor(tmpG.copy(facade).lerp(WHITE, 0.45));
  const edge = (s0: number, h0: number, s1: number, h1: number) => {
    const ux = (s1 - s0) * L, uy = (h1 - h0) * H;
    const ul = Math.hypot(ux, uy);
    if (ul < 1e-4) return;
    // normála v rovině štítu kolmo na hranu, ven z obrysu (obrys jde zleva doprava nahoře)
    const pa = -uy / ul, py = ux / ul;
    const wx = ex * pa, wz = ez * pa;
    const [fx0, fz0] = at(s0, false), [fx1, fz1] = at(s1, false), [bx0, bz0] = at(s0, true), [bx1, bz1] = at(s1, true);
    const v0 = eave - base + h0 * H, v1 = eave - base + h1 * H;
    const a = gb.vert(fx0, eave + h0 * H, fz0, wx, py, wz, 0, v0, 0);
    const b = gb.vert(fx1, eave + h1 * H, fz1, wx, py, wz, 0, v1, 0);
    const c = gb.vert(bx1, eave + h1 * H, bz1, wx, py, wz, 0, v1, 0);
    const d = gb.vert(bx0, eave + h0 * H, bz0, wx, py, wz, 0, v0, 0);
    facingQuad(gb, a, b, c, d, wx, py, wz);
  };
  edge(0, 0, prof[0][0], prof[0][1]);
  for (let k = 0; k + 1 < prof.length; k++) edge(prof[k][0], prof[k][1], prof[k + 1][0], prof[k + 1][1]);
  edge(1, prof[prof.length - 1][1], 1, 0);
}

/** aFac.z zdiva podloubí: kratší než hrana s okny, ale ne nula jako slepá štítová zeď, takže Ultra kreslí hladkou omítku průčelí */
export const ARCADE_WALL = 0.3;
/** překryv stropů dvou podloubí proti sobě (m) */
const THROUGH_LAP = 0.15;
/** počet úseků oblouku */
export const ARCH_SEG = 5;
/** výška oblouku podloubí nad patkou a výška patky nad podlahou */
export function archRise(half: number): { rise: number; spring: number } {
  const rise = Math.min(half, 1.1);
  return { rise, spring: ARCADE_H - 0.35 - rise };
}

/** Otvory, které zadní stěna podloubí skutečně kreslí: plán výloh, jinak obytný parter. */
export function arcadeRearOpenings(L: number, fl: number): { u0: number; u1: number }[] {
  if (fl >= SHOP_PACK_MIN) return shopFrontOpenings(fl);
  return fl > 0 ? parterOpenings(L, false) : [];
}

/**
 * Podloubí na hraně `s.edge` obrysu p: v rovině fasády pilíře a oblouky (líc, rub a ostění), za nimi klenba po polích,
 * zadní stěna s portály nebo výlohami (aFac jako přízemí) a příčné stěny, kde podloubí končí. Pod úrovní terénu od
 * yBase jako ostatní stěny.
 */
function addArcade(gb: Builder, p: ArrayLike<number>, s: ArcadeSpan, walls: ArcadeEnds, base: number, yBase: number, facade: Color, shop?: number, street?: HeightFn): void {
  const n = p.length / 2, i = s.edge, j = (i + 1) % n;
  const ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1];
  const len = Math.hypot(bx - ax, bz - az);
  const ex = (bx - ax) / len, ez = (bz - az) / len;
  let ox = ez, oz = -ex; // vnější normála
  if (ringArea(p) <= 0) { ox = -ox; oz = -oz; }
  const L = s.t1 - s.t0, D = s.depth;
  const floorAt = (u: number) => arcadeFloorAt(p, s, u, base, street);
  const ycAt = (u: number) => floorAt(u) + ARCADE_H;
  // bod podloubí: u = metry od začátku úseku, d = hloubka za fasádou
  const P = (u: number, d: number): [number, number] => [ax + ex * (s.t0 + u) - ox * d, az + ez * (s.t0 + u) - oz * d];
  const V = (u: number, d: number, y: number, nx: number, ny: number, nz: number, fac?: [number, number, number]) => {
    const [x, z] = P(u, d);
    return fac ? gb.vert(x, y, z, nx, ny, nz, fac[0], fac[1], fac[2]) : gb.vert(x, y, z, nx, ny, nz, s.t0 + u, y - floorAt(u), ARCADE_WALL);
  };
  // plocha napříč zdí: vodorovná souřadnice povrchu běží s hloubkou, jinak se omítka roztáhne do pruhů
  const S = (u: number, d: number, y: number, nx: number, nz: number) => V(u, d, y, nx, 0, nz, [s.t0 + u + d, y - floorAt(u), ARCADE_WALL]);
  const { centers, half } = arcadeBays(L);
  const { rise, spring: patka } = archRise(half);
  const bounds = arcadeBayBounds(L);
  gb.setColor(facade);
  // líc (d = 0, ven) a rub (d = T, do chodby) čelní stěny: pilíře a cviky nad oblouky
  // V každém poli je koruna vodorovná, stejná jako strop a spodek stěny patra.
  for (const back of [false, true]) {
    const d = back ? ARCADE_T : 0, sx = back ? -ox : ox, sz = back ? -oz : oz;
    for (let bay = 0; bay < centers.length; bay++) {
      const c = centers[bay], yc = ycAt(c), spring = floorAt(c) + patka;
      const left = bay === 0 ? 0 : bounds[bay], right = bay + 1 === centers.length ? L : bounds[bay + 1];
      const pier = (u0: number, u1: number) => {
        if (u1 - u0 < 1e-3) return;
        facingQuad(gb, V(u0, d, yBase, sx, 0, sz), V(u1, d, yBase, sx, 0, sz), V(u1, d, yc, sx, 0, sz), V(u0, d, yc, sx, 0, sz), sx, 0, sz);
      };
      pier(left, c - half);
      // oblouk zleva doprava: nad každým úsekem cvik až ke stropu podloubí
      for (let k = 0; k < ARCH_SEG; k++) {
        const t0 = Math.PI * (1 - k / ARCH_SEG), t1 = Math.PI * (1 - (k + 1) / ARCH_SEG);
        const ua = c + half * Math.cos(t0), ub = c + half * Math.cos(t1);
        const ya = spring + rise * Math.sin(t0), yb = spring + rise * Math.sin(t1);
        facingQuad(gb, V(ua, d, ya, sx, 0, sz), V(ub, d, yb, sx, 0, sz), V(ub, d, yc, sx, 0, sz), V(ua, d, yc, sx, 0, sz), sx, 0, sz);
      }
      pier(c + half, right);
    }
  }
  // ostění: boky pilířů pod patkou a podhled oblouku
  // Hluboké špalety Týnské školy a sousedního domu jsou ve stínu i v poledne.
  const shaded = facade === schoolPlaster || facade === trckaPlaster;
  gb.setColor(tmpG.copy(facade).multiplyScalar(shaded ? 0.48 : 0.9));
  for (const c of centers) {
    const spring = floorAt(c) + patka;
    for (const sgn of [-1, 1]) {
      const u = c + sgn * half, nx = -sgn * ex, nz = -sgn * ez;
      facingQuad(gb, S(u, 0, yBase, nx, nz), S(u, ARCADE_T, yBase, nx, nz), S(u, ARCADE_T, spring, nx, nz), S(u, 0, spring, nx, nz), nx, 0, nz);
    }
    let arch = 0;
    for (let k = 0; k < ARCH_SEG; k++) {
      const t0 = Math.PI * (1 - k / ARCH_SEG), t1 = Math.PI * (1 - (k + 1) / ARCH_SEG), tm = (t0 + t1) / 2;
      // normála podhledu míří ke středu oblouku
      const cu = -Math.cos(tm), cy = -Math.sin(tm) * (half / rise);
      const cl = Math.hypot(cu, cy), nx = (ex * cu) / cl, ny = cy / cl, nz = (ez * cu) / cl;
      const ua = c + half * Math.cos(t0), ub = c + half * Math.cos(t1);
      const ya = spring + rise * Math.sin(t0), yb = spring + rise * Math.sin(t1);
      // povrch podhledu: po délce oblouku a do hloubky
      const seg = arch, next = (arch += Math.hypot(ub - ua, yb - ya));
      const A = (u: number, d: number, y: number, along: number) => V(u, d, y, nx, ny, nz, [s.t0 + c - half + along, y - floorAt(c) + d, ARCADE_WALL]);
      facingQuad(gb, A(ua, 0, ya, seg), A(ub, 0, yb, next), A(ub, ARCADE_T, yb, next), A(ua, ARCADE_T, ya, seg), nx, ny, nz);
    }
  }
  // klenba: po polích mezi středy pilířů jehlan vrcholem nahoru (křížová klenba z dálky), bez oken
  gb.setColor(tmpG.copy(facade).multiplyScalar(0.82));
  const vr = Math.min(0.9, (D - ARCADE_T) * 0.3);
  // protější podloubí úzkého křídla není přesně rovnoběžné: stropy se uprostřed překryjí, jinak mezi nimi zeje škvíra
  const C = s.through ? D + THROUGH_LAP : D;
  const fl = L >= MIN_PORTAL_WALL ? (shop ?? snapFacade(L)) : 0;
  const rearCuts = s.through ? bounds : arcadeRearCuts(L, arcadeRearOpenings(L, fl));
  const rearCrown = (u: number) => {
    for (let i = 0; i + 1 < rearCuts.length; i++) if (u <= rearCuts[i + 1] + 1e-6) return ycAt((rearCuts[i] + rearCuts[i + 1]) / 2);
    return ycAt(centers[centers.length - 1]);
  };
  const dm = (ARCADE_T + C) / 2;
  let prevFront = 0, prevRear = 0;
  for (let k = 0; k + 1 < bounds.length; k++) {
    const bay0 = bounds[k], bay1 = bounds[k + 1], yFront = ycAt(centers[k]);
    const splits = [bay0, ...rearCuts.filter((u) => u > bay0 + 1e-3 && u < bay1 - 1e-3), bay1];
    for (let p = 0; p + 1 < splits.length; p++) {
      const u0 = splits[p], u1 = splits[p + 1], um = (u0 + u1) / 2, yRear = s.through ? yFront : rearCrown(um);
      // Spoj skutečné šikmé hrany obou kleneb. Výška se často liší jen na jednom
      // konci, protože zlom u výloh neleží přímo za pilířem. Líc míří do vyššího pole.
      if (u0 > 0 && (prevFront !== yFront || prevRear !== yRear)) {
        const step = (d0: number, a: number, b: number, d1: number, c: number, e: number) => {
          const dir = Math.sign(b - a || e - c), nx = dir * ex, nz = dir * ez;
          const point = (d: number, h: number) => V(u0, d, h, nx, 0, nz, ARCADE_CEILING);
          const f = point(d0, a), r = point(d1, e);
          if (a !== b) facingTri(gb, f, r, point(d0, b), nx, 0, nz);
          if (c !== e) facingTri(gb, f, point(d1, c), r, nx, 0, nz);
        };
        if ((yFront - prevFront) * (yRear - prevRear) < 0) {
          const t = (yFront - prevFront) / (yFront - prevFront + prevRear - yRear);
          const d = ARCADE_T + t * (C - ARCADE_T), y = prevFront + t * (prevRear - prevFront);
          step(ARCADE_T, prevFront, yFront, d, y, y);
          step(d, y, y, C, prevRear, yRear);
        } else step(ARCADE_T, prevFront, yFront, C, prevRear, yRear);
      }
      prevFront = yFront;
      prevRear = yRear;
      // krajní pole končí u boční stěny domu, i když je šikmá
      const leftEnd = k === 0 && p === 0, rightEnd = k + 2 === bounds.length && p + 2 === splits.length;
      const [s0, s1] = [leftEnd ? walls.skew?.start : undefined, rightEnd ? walls.skew?.end : undefined];
      const corners: [number, number][] = [[u0 - (s0?.[0] ?? 0), ARCADE_T], [u1 + (s1?.[0] ?? 0), ARCADE_T], [u1 + (s1?.[1] ?? 0), C], [u0 - (s0?.[1] ?? 0), C]];
      const k0 = s0 && walls.knee?.start, k1 = s1 && walls.knee?.end;
      if (k0) corners.push([u0 - k0[0], k0[1]]);
      if (k1) corners.splice(2, 0, [u1 + k1[0], k1[1]]);
      for (let q = 0; q < corners.length; q++) {
        const [ua, da] = corners[q], [ub, db] = corners[(q + 1) % corners.length];
        const fac = ARCADE_CEILING;
        const ya = da < dm ? yFront : yRear, yb = db < dm ? yFront : yRear;
        const a = V(ua, da, ya, 0, -1, 0, fac), b = V(ub, db, yb, 0, -1, 0, fac), c = V(um, dm, (yFront + yRear) / 2 + vr, 0, -1, 0, fac);
        // přední strana dolů: y složka (b − a) × (c − a) záporná
        const P0 = gb.pos;
        const ux = P0[b * 3] - P0[a * 3], uz = P0[b * 3 + 2] - P0[a * 3 + 2];
        const wx = P0[c * 3] - P0[a * 3], wz = P0[c * 3 + 2] - P0[a * 3 + 2];
        if (uz * wx - ux * wz <= 0) gb.tri(a, b, c); else gb.tri(a, c, b);
      }
    }
  }
  // zadní stěna: přízemí s portály nebo výlohami (provozovny v podloubí)
  gb.setColor(facade);
  const [r0, r1] = backRange(L, walls), b0 = Math.max(0, r0), b1 = Math.min(L, r1);
  if (!s.through) {
    const rear = (u0: number, u1: number, yc: number, z: number) => facingQuad(gb,
      V(u0, D, yBase, ox, 0, oz, [u0, yBase - (yc - ARCADE_H), z]), V(u1, D, yBase, ox, 0, oz, [u1, yBase - (yc - ARCADE_H), z]),
      V(u1, D, yc, ox, 0, oz, [u1, ARCADE_H, z]), V(u0, D, yc, ox, 0, oz, [u0, ARCADE_H, z]), ox, 0, oz);
    const rearSpan = (u0: number, u1: number, z: number) => {
      for (let i = 0; i + 1 < rearCuts.length; i++) {
        const a = Math.max(u0, rearCuts[i]), b = Math.min(u1, rearCuts[i + 1]);
        if (b - a > 1e-3) rear(a, b, ycAt((rearCuts[i] + rearCuts[i + 1]) / 2), z);
      }
    };
    rearSpan(b0, b1, fl);
    // doplněk k šikmé boční stěně je holá zeď, okna se rozpočítají jen na délku podloubí
    // Doplňky leží mimo [0, L]. Řezy výloh by je celé odřízly, proto jen převezmou výšku krajního pole.
    if (r0 < b0 - 0.02) rear(r0, b0, rearCrown(b0), 0);
    if (r1 > b1 + 0.02) rear(b1, r1, rearCrown(b1), 0);
  }
  // příčné stěny na koncích
  const yStart = ycAt(centers[0]), yEnd = ycAt(centers[centers.length - 1]);
  if (walls.start) facingQuad(gb, S(0, 0, yBase, ex, ez), S(0, D, yBase, ex, ez), S(0, D, yStart, ex, ez), S(0, 0, yStart, ex, ez), ex, 0, ez);
  if (walls.end) facingQuad(gb, S(L, 0, yBase, -ex, -ez), S(L, D, yBase, -ex, -ez), S(L, D, yEnd, -ex, -ez), S(L, 0, yEnd, -ex, -ez), -ex, 0, -ez);
  // vnější boky krajních pilířů: na nároží a u ustupujícího souseda je vidět celá tloušťka zdi
  for (const [closed, u, o, yc] of [[walls.start, 0, -1, yStart], [walls.end, L, 1, yEnd]] as const) {
    const nx = ex * o, nz = ez * o;
    if (!closed) facingQuad(gb, S(u, 0, yBase, nx, nz), S(u, ARCADE_T, yBase, nx, nz), S(u, ARCADE_T, yc, nx, nz), S(u, 0, yc, nx, nz), nx, 0, nz);
  }
  // dostavba chodby za vystouplým pilířem: vnitřní líc čela, zadní stěna a strop
  const wall = ([x0, z0, x1, z1]: ArcadeLink['front'], sx: number, sz: number) => {
    const w = Math.hypot(x1 - x0, z1 - z0), at = (x: number, z: number, y: number, u: number) => gb.vert(x, y, z, sx, 0, sz, u, y - floorAt(0), ARCADE_WALL);
    const yc = ycAt(centers[0]);
    facingQuad(gb, at(x0, z0, yBase, 0), at(x1, z1, yBase, w), at(x1, z1, yc, w), at(x0, z0, yc, 0), sx, 0, sz);
  };
  const tops: number[][] = [];
  gb.setColor(facade);
  for (const l of walls.links ?? []) {
    const { front: f } = l, top = linkTop(l);
    if (Math.hypot(f[2] - f[0], f[3] - f[1]) > 0.02) wall(f, -ox, -oz);
    // líc zadní stěny míří k čelu
    for (const w of linkBacks(l)) {
      const len = Math.hypot(w[2] - w[0], w[3] - w[1]);
      let nx = -(w[3] - w[1]) / len, nz = (w[2] - w[0]) / len;
      if (((f[0] + f[2]) / 2 - w[0]) * nx + ((f[1] + f[3]) / 2 - w[1]) * nz < 0) { nx = -nx; nz = -nz; }
      wall(w, nx, nz);
    }
    tops.push(top);
  }
  // chodba podél cesty dál domem
  for (const h of [s.halls?.start, s.halls?.end]) if (h) {
    for (const w of h.walls) wall(w.s, w.nx, w.nz);
    tops.push(...h.tops);
  }
  gb.setColor(tmpG.copy(facade).multiplyScalar(0.82));
  for (const t of tops) {
    const top = (k: number) => gb.vert(t[k], ycAt(centers[0]), t[k + 1], 0, -1, 0, ...ARCADE_CEILING);
    let k = 2;
    for (; k + 5 < t.length; k += 4) facingQuad(gb, top(0), top(k), top(k + 2), top(k + 4), 0, -1, 0);
    // lichý počet vrcholů (nároží s průsečíkem zadních stěn): zbývá jeden trojúhelník
    if (k + 3 < t.length) {
      const down = (t[k + 1] - t[1]) * (t[k + 2] - t[0]) - (t[k] - t[0]) * (t[k + 3] - t[1]) <= 0;
      gb.tri(top(0), top(down ? k : k + 2), top(down ? k + 2 : k));
    }
  }
}

/** vyložení arkýře (m), spodek boxu nad terénem a výška krakorce pod ním */
const ORIEL_D = 0.85, ORIEL_Y = 3.6, ORIEL_CORBEL = 0.75;

/**
 * Arkýř na ose okna průčelí délky len (hrana a→b, vnější normála n): box přes jedno až dvě patra s oknem v každém patře
 * (patra stejná jako na fasádě), pod ním krakorec sbíhající ke zdi, nahoře pultová stříška.
 */
function addOriel(gb: Builder, ax: number, az: number, bx: number, bz: number, nx: number, nz: number, base: number, eave: number, seed: number, facade: Color, roof: Color): void {
  const len = Math.hypot(bx - ax, bz - az), ex = (bx - ax) / len, ez = (bz - az) / len;
  const H = snapFacade(eave - base), floors = floorCount(H), fh = (H - FLOOR_H) / floors;
  // nad arkýřem zůstane aspoň jedno patro nebo metr zdi pod římsou
  const k = Math.min(2, floors - 1);
  if (k < 1 || fh < 2.4) return;
  const bays = bayCount(len), bay = len / bays;
  const W = Math.min(2.6, Math.max(1.9, bay * 0.8));
  const c = (Math.min(bays - 1, Math.floor(seed * bays)) + 0.5) * bay;
  if (c - W / 2 < 0.2 || c + W / 2 > len - 0.2) return;
  const y0 = base + ORIEL_Y, y1 = base + FLOOR_H + k * fh + 0.1, pack = packFacade(H, 0);
  const V = (u: number, d: number, y: number, x: number, yy: number, z: number, e0 = 0, e1 = 0, e2 = 0, e3 = 0) =>
    gb.vert(ax + ex * (c - W / 2 + u) + nx * d, y, az + ez * (c - W / 2 + u) + nz * d, x, yy, z, e0, e1, e2, e3);
  // zdivo bez oken jako podloubí: s výškou nad zemí na něj svítí lampy, s nulou by boky a krakorec byly v noci černé
  const S = (u: number, d: number, y: number, x: number, yy: number, z: number) => V(u, d, y, x, yy, z, u + d, y - base, ARCADE_WALL);
  gb.setColor(tmpG.copy(facade).lerp(WHITE, 0.3));
  // čelo s okny a boky (bez oken)
  // Shader střední kvality kreslí okna jen na zdi od MIN_WINDOW_WALL, užší čelo proto rozpočítá jedno okno na tuto délku.
  const w = Math.max(MIN_WINDOW_WALL, snapFacade(W)), v0 = y0 - base, v1 = y1 - base;
  facingQuad(gb, V(0, ORIEL_D, y0, nx, 0, nz, 0, v0, w, pack), V(W, ORIEL_D, y0, nx, 0, nz, w, v0, w, pack), V(W, ORIEL_D, y1, nx, 0, nz, w, v1, w, pack), V(0, ORIEL_D, y1, nx, 0, nz, 0, v1, w, pack), nx, 0, nz);
  for (const [u, s] of [[0, -1], [W, 1]]) {
    const sx = ex * s, sz = ez * s;
    facingQuad(gb, S(u, 0, y0, sx, 0, sz), S(u, ORIEL_D, y0, sx, 0, sz), S(u, ORIEL_D, y1, sx, 0, sz), S(u, 0, y1, sx, 0, sz), sx, 0, sz);
  }
  // krakorec: čelní plocha od spodní hrany ke zdi a dva trojúhelné boky
  const yc = y0 - ORIEL_CORBEL, il = Math.hypot(ORIEL_D, ORIEL_CORBEL), kn = ORIEL_CORBEL / il, ky = -ORIEL_D / il, q = W * 0.2;
  facingQuad(gb, S(q, 0, yc, nx * kn, ky, nz * kn), S(W - q, 0, yc, nx * kn, ky, nz * kn), S(W, ORIEL_D, y0, nx * kn, ky, nz * kn), S(0, ORIEL_D, y0, nx * kn, ky, nz * kn), nx * kn, ky, nz * kn);
  for (const [u, u2, s] of [[0, q, -1], [W, W - q, 1]]) {
    const sl = Math.hypot(ORIEL_CORBEL, q), sx = ex * s * ORIEL_CORBEL / sl, sy = -q / sl, sz = ez * s * ORIEL_CORBEL / sl;
    facingTri(gb, S(u, 0, y0, sx, sy, sz), S(u, ORIEL_D, y0, sx, sy, sz), S(u2, 0, yc, sx, sy, sz), sx, sy, sz);
  }
  // stříška: tři roviny k zdi
  gb.setColor(roof);
  const o = 0.12, yr = y1 + 0.75, D = ORIEL_D + o, rl = Math.hypot(D, 0.75), rn = 0.75 / rl, ry = D / rl;
  facingQuad(gb, V(-o, D, y1, nx * rn, ry, nz * rn), V(W + o, D, y1, nx * rn, ry, nz * rn), V(W - q, 0, yr, nx * rn, ry, nz * rn), V(q, 0, yr, nx * rn, ry, nz * rn), nx * rn, ry, nz * rn);
  for (const [u, u2, s] of [[-o, q, -1], [W + o, W - q, 1]]) {
    const m = q + o, sl = Math.hypot(0.75, m), sx = ex * s * 0.75 / sl, sy = m / sl, sz = ez * s * 0.75 / sl;
    facingTri(gb, V(u, 0, y1, sx, sy, sz), V(u, D, y1, sx, sy, sz), V(u2, 0, yr, sx, sy, sz), sx, sy, sz);
  }
}

// D90–122: stávající opory pod novým okapem. Stejný výběr pro fasádu a kolizní pásy workeru.
export function keepIprLedge(tx: number, tz: number, id: number): boolean {
  if (tx === -4 && tz === 0) return id === 31616658;
  if (tx === 1 && tz === -2) return id === 179176517;
  if (tx === -1 && tz === -1) return id === 27820693 || id === 30123528 || id === 30825681 || id === 27820691 || id === 67242 || id === 27820478 || id === 30825236 || id === 37052860 || id === 27820566 || id === 37086978 || id === 37086992 || id === 27820567 || id === 27859076 || id === 640315982 || id === 37086981;
  if (tx === -1 && tz === 0) return id === 2850989 || id === 37086054 || id === 27820578 || id === 2318356 || id === 173673070;
  if (tx === -1 && tz === 2) return id === 28787686;
  if (tx === -3 && tz === 1) return id === 30475393 || id === 30286191 || id === 581257217 || id === 30092185;
  if (tx === -2 && tz === -2) return id === 28701197;
  if (tx === -2 && tz === 1) return id === 32122022;
  if (tx === -3 && tz === -1) return id === 5651348 || id === 77397 || id === 74162 || id === 26426952 || id === 29168890 || id === 30808710 || id === 31543533;
  if (tx === 0 && tz === 2) return id === 585682844 || id === 983642340 || id === 31514843 || id === 31513597 || id === 31654693;
  if (tx === 2 && tz === 0) return id === 30761535;
  if (tx === 2 && tz === -2) return id === 179173605 || id === 520045816 || id === 2122812;
  if (tx === 1 && tz === 1) return id === 31777516 || id === 31777524 || id === 31777547 || id === 31777121 || id === 31777120;
  if (tx === 0 && tz === 1) return id === 31516049 || id === 68416 || id === 4265915 || id === 30745816 || id === 30249558 || id === 30247535 || id === 27850912 || id === 5912240 || id === 27851038 || id === 30158144 || id === 27909228 || id === 30158147;
  if (tx === 0 && tz === 0) return id === 585128463 || id === 173673227 || id === 927257805 || id === 173673110 || id === 173673013 || id === 5117185 || id === 31776143 || id === 5120077 || id === 2318351 || id === 173673120 || id === 12549009 || id === 34114711 || id === 31776867 || id === 27909063 || id === 128154;
  if (tx === -5 && tz === 0) return id === 34686709;
  if (tx === -2 && tz === 0) return id === 30872480 || id === 36975860 || id === 36975861 || id === 75095 || id === 68821 || id === 36975855;
  if (tx === -3 && tz === 0) return id === 30325707 || id === 69196 || id === 5651356 || id === 30790254 || id === 29169107 || id === 73769 || id === 73783 || id === 60020 || id === 30789603 || id === 512579220 || id === 518304500;
  if (tx === -2 && tz === -1) return id === 30872470 || id === 511467471 || id === 28269723;
  if (tx === -4 && tz === -1) return id === 295827 || id === 140575 || id === 31617385 || id === 31617386 || id === 86178 ||
    id === 86198 || id === 295828 || id === 142251;
  if (tx === 1 && tz === 0) return id === 30751767 || id === 30774546 || id === 30751773 || id === 30094066 || id === 30094130 || id === 30763906 || id === 30751776 || id === 30093859 || id === 27124730 ||
    id === 5322093 || id === 27627769 || id === 30763913 || id === 274501590 ||
    id === 73208 || id === 30093843 || id === 30093844 ||
    id === 30751770 || id === 30774518 || id === 511462519 || id === 559083008;
  if (tx === 1 && tz === -1) return id === 158484394 || id === 179172308 || id === 179172296 || id === 36746187 || id === 179172310 || id === 35329659 || id === 179173598 || id === 179173631 || id === 179176512 || id === 179176528 || id === 179176530 ||
    id === 556379477 || id === 36733869 || id === 179172304 || id === 179172311 ||
    id === 161618 || id === 35329658 || id === 36733867 || id === 179172303 ||
    id === 2390771 || id === 36733876;
  return false;
}

/** hradba s doloženým cimbuřím (docs/VISUALS.md) */
const CRENELLATED = 'Hladová zeď';
export const rytirskaCornice = (id: number) => id === 2850988 || id === 30279219 || id === 27859077 || id === 30824387 || id === 27859062;
export const TRZISTE_CORNICE = 30286744;
export const KLAROV_CORNICE = 30867772;
export const josefovCornice = (id: number) => id === 27820694 || id === 141898351 || id === 37052876;
const V_TEMPLU = 173673110;
// Nižší ze zaměřených kót obou uličních hran IPR, t_0_0, stavba 2531.
// Stejná výška a průsečík čel patří i náhradnímu domu před načtením IPR.
const TEMPLE_STREET_EAVE = 22.010776278990626;
// Celetná 27, fotografie a NPÚ v docs/visuals/nizke-domy-2.md.
// Tři řady, v každé osm oken ve skupinách 1–2–2–2–1. Rozměry a polohy
// os v metrech jsou odhad z fotografie; členění parteru používá stávající plán.
const templeAxes = [[0.18, 0.56, 0.80], [0.12, 0.28, 0.48, 0.64, 0.87]];
function templeFront(rec: BuildingRec): boolean {
  if (rec.id !== V_TEMPLU || rec.p.length !== 34) return false;
  const p = rec.p;
  // Hrany 13 a 14 vymezují průčelí od Celetné k nároží v Templové.
  return p[26] >= 331 && p[26] <= 333 && p[27] >= 22 && p[27] <= 23 &&
    p[30] >= 314 && p[30] <= 315 && p[31] >= 28 && p[31] <= 30;
}

function templeEaves(rec: BuildingRec): (number | undefined)[] | undefined {
  if (!templeFront(rec)) return;
  const eaves: (number | undefined)[] = [];
  eaves[12] = eaves[13] = eaves[14] = TEMPLE_STREET_EAVE;
  return eaves;
}

/** Náhradní střecha a její pochozí plocha musí dosedat na zvýšené průčelí. */
function fallbackEave(info: PlacedBuilding, roofH: number): number {
  if (info.rec.id === WIEHL) return WIEHL_EAVE;
  const osm = info.top - roofH;
  return templeFront(info.rec) ? Math.max(osm, TEMPLE_STREET_EAVE) : osm;
}
// Ve výřezu Geofabrik 2026-12-01 mají vnitřní obvod elevator=yes nebo
// indoor=room jen tyto dvě relace budov. Vydané BIN ukládají jen obrys,
// bez značek vnitřní cesty. Zachováme stěny místnosti a zakryjeme ji střechou.
const ELEVATOR_ROOMS = new Set([
  12261847, // vnitřní cesta 902678814
  12261848, // vnitřní cesta 902678817
]);
function elevatorRoofOpening<T>(rec: { id: number; holes?: ArrayLike<T> }): T | undefined {
  return ELEVATOR_ROOMS.has(rec.id) && rec.holes?.length === 1 ? rec.holes[0] : undefined;
}

const KAMENNY_BERANEK = 34114710;
// Staroměstské náměstí 551/17, NPÚ 1000150630 a fotografie Tilman2007
// (Wikimedia Commons, Praha 1, Staroměstské náměstí 551-17 20170809 005).
// Čtyři osy ve třech patrech, nad nimi dvě drobná okna ve štítu.
// Polohy os a velikosti otvorů jsou odhadem z fotografie.
const lambFront = [18, 19, 20, 0, 1, 2, 3, 4, 5];
const lambAxes = new Map<number, { first: number; axes: number[] }>([
  [18, { first: 0, axes: [0.56] }],
  [1, { first: 1, axes: [0.23, 0.77] }],
  [5, { first: 3, axes: [0.54] }],
]);
function lambEaves(info: PlacedBuilding): (number | undefined)[] | undefined {
  const { rec, iprRoof } = info;
  if (rec.id !== KAMENNY_BERANEK || !iprRoof || rec.p.length !== 42) return;
  const p = rec.p;
  if (Math.abs(p[36] - 34.5) > 0.1 || Math.abs(p[37] - 36.5) > 0.1 ||
      Math.abs(p[12] - 48) > 0.1 || Math.abs(p[13] - 32.6) > 0.1) return;
  const top = Math.min(...lambFront.map(i => {
    const j = (i + 1) % (p.length / 2);
    return joinedEave(iprRoof, p[2 * i], p[2 * i + 1], p[2 * j], p[2 * j + 1]);
  }));
  if (top <= iprRoof.eave) return;
  const eaves: (number | undefined)[] = [];
  for (const i of lambFront) eaves[i] = top;
  return eaves;
}
function lambAttic(gb: Builder, info: PlacedBuilding, eave: number, tile?: [number, number]): void {
  // Zachovej osy půdních oken. Zblízka je jejich podkladem souvislý
  // ozdobný štít, v přehledu drží zvětšený odstup od původní stěny IPR.
  const p = info.rec.p, ax = p[2], az = p[3], dx = p[4] - ax, dz = p[5] - az;
  const x = tile ? ax : p[36], z = tile ? az : p[37];
  const sx = tile ? dx : p[12] - x, sz = tile ? dz : p[13] - z;
  const length = Math.hypot(sx, sz), ux = sx / length, uz = sz / length;
  const sign = ringArea(p) > 0 ? 1 : -1;
  const nx = sign * uz, nz = -sign * ux, depth = tile ? 0.18 : LAMB_GABLE_FACE + 0.014;
  if (joinedEave(info.iprRoof!, ax, az, p[4], p[5]) < eave + 1.48) return;
  if (tile) gb.setColor(CLAM_GLASS);
  const pack = packFacade(2 * FLOOR_H, 0), half = tile ? 0.28 : 0.43;
  const bottom = tile ? 0.58 : 0.38, top = tile ? 1.28 : 1.48;
  for (const center of [0.37, 0.72]) {
    const along = (ax + center * dx - x) * ux + (az + center * dz - z) * uz;
    const at = (u: number, y: number, s: number, v: number) => gb.vert(
      x + (along + u) * ux + nx * depth, eave + y, z + (along + u) * uz + nz * depth,
      nx, 0, nz, tile?.[0] ?? s, tile?.[1] ?? v, tile ? 1 : BAY_W, tile ? 0 : pack);
    facingQuad(gb, at(-half, bottom, 0.64, UPPER_START), at(half, bottom, 2.46, UPPER_START),
      at(half, top, 2.46, 2 * FLOOR_H), at(-half, top, 0.64, 2 * FLOOR_H), nx, 0, nz);
  }
}
/** korunní římsa pod okapem na volných hranách: šikmý podhled od zdi a čelo, nahoře přesah tašek k okapu, na koncích boky */
function addCornices(gb: Builder, info: PlacedBuilding, keepCornice: boolean): void {
  if (info.rec.id === MORZIN) return;
  // Worker může při dokončení IPR sestavit stejnou dlaždici znovu ještě před odesláním.
  if (info.rec.id === LETNA_CHATEAU || tollhousePart(info.rec.id)) return;
  info.ledges = undefined;
  if (isVinohradyTheatre(info.rec.id) || isFlorencMuseum(info.rec.id) || isAntonin(info.rec.id) || isCastle(info.rec.id) || strakaDome(info.rec) || isPetrinChurch(info.rec.id)) return;
  if (info.iprRoof && info.rec.id !== KOLOWRAT && info.rec.id !== HERZOG && !keepCornice) return;
  if (info.wall) {
    if (info.rec.name !== CRENELLATED) return;
    gb.setColor(tmpC.set(buildingStyle(info.rec).facade));
    addMerlons(gb, info.rec.p, info.rec.h, info.wall.height);
    return;
  }
  if (!info.freeEdges || isOpenCanopy(info.rec) || masonryWalls(info)) return;
  const { rec } = info, p = rec.p, n = p.length / 2, st = buildingStyle(rec);
  // U Wiehlova domu zbývá mezi okny pás od 79,6 do 83 % výšky průčelí.
  const measured = !info.iprRoof ? colloredoRoof(rec.id) : undefined;
  const originalEave = measured?.eave ?? (rec.id === WIEHL ? info.base + 0.82 * (WIEHL_EAVE - info.base) : info.top - pitchedRoofH(rec, st.area));
  const temple = templeEaves(rec);
  const sg = ringArea(p) > 0 ? 1 : -1;
  const stucco = tmpC.set(st.facade).lerp(WHITE, 0.45), tiles = tmpR.set(st.roof);
  const dir = (i: number) => {
    const j = (i + 1) % n, dx = p[j * 2] - p[i * 2], dz = p[j * 2 + 1] - p[i * 2 + 1], l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l, l];
  };
  // na konci hrany: volná sousední hrana u vypuklého rohu = protáhnout o vyložení, jinak rovný konec s bokem
  const turn = (i: number, j: number) => { const a = dir(i), b = dir(j); return (a[0] * b[1] - a[1] * b[0]) * sg; };
  const cornerOffset = (i: number, j: number, depth: number) => {
    const a = dir(i), b = dir(j);
    return depth * turn(i, j) / (1 + a[0]*b[0] + a[1]*b[1]);
  };
  // Toskánský palác má na hranách 6–14 vlastní římsy. Původní pás
  // ve výšce dvorního okapu procházel okny patra směrem do náměstí.
  const ledgeEdges = rec.id === TUSCAN ? new Set([...info.freeEdges].filter(i => i < 6 || i >= 15))
    : measured ? new Set([...info.freeEdges].filter(i => !colloredoStreetEdge(rec.id, rec.p, i) || rec.id === COLLOREDO && i === 2))
    : info.freeEdges;
  for (const i of ledgeEdges) {
    const [ex, ez, wallLen] = dir(i), nx = ez * sg, nz = -ex * sg, j = (i + 1) % n, h = (i - 1 + n) % n;
    // Nižší dvorní římsa V Templu končí za zalomením. Její čelo
    // by v úrovni ulice jinak vyčnívalo pod samostatným vyšším okapem.
    const setback = temple && i === 11 ? 2 * CORNICE_D : 0;
    const len = wallLen - setback;
    const eave = temple?.[i] ?? originalEave;
    const joinA = ledgeEdges.has(h) && temple?.[i] === temple?.[h];
    const joinB = ledgeEdges.has(j) && temple?.[i] === temple?.[j];
    // V Templu se oba odsazené líce setkají v průsečíku. U vnitřního
    // rohu přesah záporně zkrátí celou římsu včetně pochozího pásu.
    const ext = (a: number, b: number) => temple?.[i] !== undefined
      ? cornerOffset(a, b, CORNICE_D) : Math.max(0, Math.min(1, turn(a, b))) * CORNICE_D;
    let a = joinA ? -ext(h, i) : 0, b = len + (joinB ? ext(i, j) : 0);
    const x = p[i * 2], z = p[i * 2 + 1];
    // pod křídlem paláce by římsa obecného domu prorostla lícem ven
    if (rec.id === CLAM_GALLAS && clamCovers((x + p[j * 2]) / 2, (z + p[j * 2 + 1]) / 2)) continue;
    (info.ledges ??= []).push(eave + 0.02, x, z, p[j * 2] - setback * ex, p[j * 2 + 1] - setback * ez,
      x + ex*b + nx*CORNICE_D, z + ez*b + nz*CORNICE_D, x + ex*a + nx*CORNICE_D, z + ez*a + nz*CORNICE_D);
    const V = (u: number, d: number, y: number, x: number, yy: number, z: number) => gb.vert(p[i * 2] + ex * u + nx * d, y, p[i * 2 + 1] + ez * u + nz * d, x, yy, z, 0, 0, 0);
    gb.setColor(stucco);
    const feet = info.iprRoof && info.corniceSoffits;
    const skirt = feet && feet.has(i) && rec.id === 30325707;
    if (!skirt && feet?.has(i)) {
      // Po ověření obou větví ve facadeLevels se čelo, podhled
      // a kryt setkají na stejné hraně. Pás pro kolize je už uložen.
      if (feet.has(h)) a = cornerInset(dir(h), dir(i), turn(h, i))!;
      if (feet.has(j)) b = len - cornerInset(dir(i), dir(j), turn(i, j))!;
    }
    const foot = feet?.get(i) ?? eave - CORNICE_H;
    const yb = skirt ? soffitInset(eave) : foot;
    let u0 = 0, u1 = len, depth = 0;
    if (skirt) {
      // Původní přesah, čelo a horní kryt zůstávají celé. Jen spodní
      // hrana podhledu končí na líci dvoucentimetrového soklu.
      const offset = (l: number, r: number) => {
        const A = dir(l), B = dir(r);
        return LIP * turn(l, r) / (1 + A[0]*B[0] + A[1]*B[1]);
      };
      depth = LIP;
      if (feet.has(h)) u0 -= offset(h, i);
      if (feet.has(j)) u1 += offset(i, j);
      facingQuad(gb, V(0,0,foot,0,-1,0), V(len,0,foot,0,-1,0),
        V(u1,LIP,foot,0,-1,0), V(u0,LIP,foot,0,-1,0), 0,-1,0);
      facingQuad(gb, V(u0,LIP,foot,nx,0,nz), V(u1,LIP,foot,nx,0,nz),
        V(u1,LIP,yb,nx,0,nz), V(u0,LIP,yb,nx,0,nz), nx,0,nz);
      for (const [at, tip, next, sign] of [[0, u0, h, -1], [len, u1, j, 1]]) {
        if (feet.has(next)) continue;
        const sx = ex * sign, sz = ez * sign;
        facingQuad(gb, V(at,0,foot,sx,0,sz), V(tip,LIP,foot,sx,0,sz),
          V(tip,LIP,yb,sx,0,sz), V(at,0,yb,sx,0,sz), sx,0,sz);
      }
    }
    const ym = eave - 0.16, il = Math.hypot(CORNICE_D - depth, ym - yb), un = (ym - yb) / il, uy = -(CORNICE_D - depth) / il;
    facingQuad(gb, V(u0, depth, yb, nx * un, uy, nz * un), V(u1, depth, yb, nx * un, uy, nz * un), V(b, CORNICE_D, ym, nx * un, uy, nz * un), V(a, CORNICE_D, ym, nx * un, uy, nz * un), nx * un, uy, nz * un);
    facingQuad(gb, V(a, CORNICE_D, ym, nx, 0, nz), V(b, CORNICE_D, ym, nx, 0, nz), V(b, CORNICE_D, eave + 0.02, nx, 0, nz), V(a, CORNICE_D, eave + 0.02, nx, 0, nz), nx, 0, nz);
    gb.setColor(tiles);
    facingQuad(gb, V(a, CORNICE_D, eave + 0.02, 0, 1, 0), V(b, CORNICE_D, eave + 0.02, 0, 1, 0), V(len, 0, eave + CORNICE_CAP, 0, 1, 0), V(0, 0, eave + CORNICE_CAP, 0, 1, 0), 0, 1, 0);
    gb.setColor(stucco);
    // Uzavřeme pouze odkrytý rub původního krytu směrem ke střeše.
    // Sklon střechy se může s krytem protnout i uvnitř úseku.
    const cap = eave + CORNICE_CAP;
    if (info.iprRoof) for (const { a: left, b: right } of info.corniceBacks?.get(i) ?? []) {
      const end = (point: P3): P3 => {
        if (point[1] <= cap) return [point[0], cap, point[2]];
        const t = (cap - left[1]) / (right[1] - left[1]);
        return [left[0] + t * (right[0] - left[0]), cap, left[2] + t * (right[2] - left[2])];
      };
      iprWall(gb, end(left), end(right), Math.min(left[1], cap), Math.min(right[1], cap), -nx, -nz);
    }
    for (const [u, s, join] of [[0, -1, joinA], [len, 1, joinB]] as [number, number, boolean][]) {
      if (join && !skirt) continue;
      const sx = ex * s, sz = ez * s;
      if (skirt) {
        const tip = s < 0 ? u0 : u1, outer = s < 0 ? a : b;
        facingQuad(gb, V(tip,LIP,yb,sx,0,sz), V(outer,CORNICE_D,ym,sx,0,sz),
          V(outer,CORNICE_D,eave+LIP,sx,0,sz), V(u,0,cap,sx,0,sz), sx,0,sz);
        if (!feet.has(s < 0 ? h : j)) facingTri(gb, V(u,0,yb,sx,0,sz), V(tip,LIP,yb,sx,0,sz), V(u,0,cap,sx,0,sz), sx,0,sz);
        continue;
      }
      facingQuad(gb, V(u, 0, yb, sx, 0, sz), V(u, CORNICE_D, ym, sx, 0, sz), V(u, CORNICE_D, eave + 0.02, sx, 0, sz), V(u, 0, eave + CORNICE_CAP, sx, 0, sz), sx, 0, sz);
    }
  }
}

/** trojúhelník s přední stranou ve směru (nx, ny, nz) */
function facingTri(gb: Builder, a: number, b: number, c: number, nx: number, ny: number, nz: number, walkable = false): void {
  const P = gb.pos;
  const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
  const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
  if ((uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz >= 0) {
    gb.tri(a, b, c); if (walkable) gb.supportTriangle(a, b, c);
  } else {
    gb.tri(a, c, b); if (walkable) gb.supportTriangle(a, c, b);
  }
}

/** čtyřúhelník a, b, c, d (po obvodu) s přední stranou ve směru (nx, ny, nz): pořadí podle (b − a) × (c − a) */
function facingQuad(gb: Builder, a: number, b: number, c: number, d: number, nx: number, ny: number, nz: number): void {
  const P = gb.pos;
  const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
  const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
  const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
  if (cx * nx + cy * ny + cz * nz >= 0) { gb.tri(a, b, c); gb.tri(a, c, d); } else { gb.tri(a, c, b); gb.tri(a, d, c); }
}

const WHITE = new Color(1, 1, 1);
const tmpG = new Color();

/** Omítky podle fotografií, kde je barva z OSM zástupná nebo chybí: kostel sv. Voršily (lososová pole průčelí), dům U Zlatého rohu (žlutý),
 *  Richtrův dům čp. 459 na Malém náměstí ve dvou obrysech (šedobílý od opravy v roce 2002)
 *  a kamenné pilíře jeho portiku v dálce, kde model nahrazují hranoly. */
// Jen vysoké křídlo Staroměstské tržnice, ne hala ani náhradní obrys bez kót.
const pavlovaPlaster = new Color('#b49f8c');
const marketFront = (b: { id: number; h: number }) => b.id === 8264119 && b.h > 20;
// Klementinum (3366616) má stejný okr jako jeho modelované průčelí, aby z dálky neměnilo odstín.
const CLAM_GLASS = new Color('#121314');
// Clam-Gallasův palác (2318358) má po obnově šedý nátěr, stejný jako modelované křídlo do Husovy.
// Muzeum na Letné má hnědočervené režné zdivo. OSM firebrick je výrazně sytější.
const HOUSE_COLOURS = new Map([
  // Krémová omítka doložená ve dvoře a na nábřeží, na nepřístupných bocích odhad podle průčelí.
  [COLLOREDO, COLLOREDO_PLASTER], [COLLOREDO_PASSAGE, COLLOREDO_PLASTER], [COLLOREDO_PIER, COLLOREDO_PLASTER],
  [KAMENNY_BERANEK, '#e5e0d4'], [KOUNICKY, KOUNICKY_COLOUR], [BLACK_EAGLE, BLACK_EAGLE_COLOUR], [25456828, '#95654e'], [28517376, '#d6a396'], [27859034, '#efdc9f'], [2437983, '#d9dad6'], [445462651, '#d9dad6'], [479303837, '#968c7e'], [479303855, '#968c7e'], [3366616, '#ddc096'], [2318358, '#a5a1a1'],
]);

// Doložený výchozí odstín domu nebo jeho částí je shodný v LOD0 i LOD1.
// Členství je podle ID, protože vzdálené půdorysy nenesou jméno stavby.
const SHARED_FACADE_COLOURS = new Map<number, string>();
const SHARED_FACADES: readonly { parts: readonly number[]; colour: string }[] = [
  // Hlavní tělo UPM po obnově. Střed, boční křídla a oba rizality mají stejný světlý kámen.
  { parts: [491284270, 491284267, 491284268, 491284269], colour: '#d8ceb9' },
  // Dům U Anděla na kohoutě, Karlova 145/25. Krémový odstín uliční omítky podle fotografie Ondřeje Kořínka na Commons.
  { parts: [2318344], colour: '#dfd2b9' },
];
for (const { parts, colour } of SHARED_FACADES)
  for (const id of parts) SHARED_FACADE_COLOURS.set(id, colour);

/** společná pravidla vzhledu pro LOD0 i LOD1 (aby barvy při přechodu neskákaly) */
export function buildingStyle(b: { id: number; h: number; rise?: number; roofColour?: RoofColour; p: ArrayLike<number>; c?: string; rc?: string; rm?: string; built?: string; roof?: string; t?: string; name?: string; holes?: ArrayLike<unknown> }, area = Math.abs(ringArea(b.p))) {
  const seed = hash01(b.id);
  // části kostelů památek mají jméno jen v LOD0 (LOD bloky jméno nenesou); lodě mají barvu z OSM, takže se
  // při přechodu LOD barva mění jen u drobných částí bez barvy, které LOD bloky stejně slučují nebo vynechávají
  const masonryHall = traditionalHall(b, area, b.roof);
  const kind = masonryHall ? 'hall' : classifyBuilding(b, area);
  const stone = stoneWalls(b, area) === 'tower' && !b.c;
  const churchStone = (b.name !== undefined && CHURCH_NAMES.has(b.name)) || isBaroqueChurch(b);
  const fallback = masonryHall ? '#e4d3b3' : kind === 'office' ? '#889da8' : kind === 'panel' ? '#d7cdbb' : churchStone ? CHURCH_STONE : stone ? TOWER_STONE : FACADES[Math.floor(seed * FACADES.length)];
  const profile = modernFacadeProfile(b.id);
  const academy = b.id === STRAKA || b.id === 480200018 || b.id === 480200014;
  const plaster = SHARED_FACADE_COLOURS.get(b.id) ?? fallback;
  const facade = b.id === BARRACKS ? '#d89189' : academy ? '#e5cfac' : marketFront(b) ? '#eed9af' : vitusMasonry(b) ? VITUS_STONE : profile?.color ?? FACADE_HOUSES.get(b.id)?.color ?? (HOUSE_COLOURS.get(b.id) ?? (b.c ? safeColor(b.c, plaster) : plaster));
  const modern = !masonryHall && (kind === 'modern-residential' || kind === 'panel' || kind === 'hall' || b.h > 32 || area > 4000 || MODERN_TYPES.has(b.t ?? ''));
  const hallRise = b.id === JOSEPH ? 5 : districtHallRoofRise(b);
  const canopy = isOpenCanopy(b);
  // Změřený sklon (IPR) má přednost před odhadem ploché střechy z výšky, plochy a druhu domu. Domy, které jsou
  // i přes rozdíl výšek ve skutečnosti ploché, mají v datech rise 0 (docs/VYSKY-IPR.md).
  const surveyedPitch = (b.rise ?? 0) >= SURVEYED_PITCH && kind !== 'modern-residential' && kind !== 'panel';
  // Vily kolonie Baba mají ploché střechy, rozdíl kót u nich dělá schodišťová nástavba nebo atika.
  // Výtahové věže na Malovance mají jednu plochou střechu přes okraj i místnost.
  const roofShape = elevatorRoofOpening(b) ? 'flat' : b.id === BARRACKS ? 'hipped' : b.id === JOSEPH ? 'gabled' : profile?.roofShape ?? FACADE_HOUSES.get(b.id)?.roof ?? b.roof ?? (canopy ? 'flat' : masonryHall ? 'gabled' : hallRise ? 'gabled' : b.rise === 0 || BABA_VILLAS.has(b.id) || modern && !surveyedPitch ? 'flat' : 'hipped');
  // Střecha bez stěn je plechová nebo z lepenky, tašky jen podle materiálu či barvy z OSM.
  // Barva z profilu památky platí přede vším, výslovný materiál nebo barva z OSM má přednost před roof-colours.json.
  const seen = !profile?.roof && !canopy && b.roofColour && !b.rm?.trim() && !b.rc?.trim() ? ROOF_TONES[b.roofColour] : undefined;
  const covering = academy || b.id === BARRACKS ? 'slate' : profile?.roof ? 'metal' : !seen ? roofCover(b, canopy ? 'flat' : roofShape, modern && !(surveyedPitch && kind !== 'hall')) : seen.kind === 'red' && roofShape === 'flat' ? 'metal'
    : seen.kind === 'grey' && roofShape !== 'flat' && FAMILY_TYPES.has(b.t ?? '') ? 'slate' : SEEN_COVER[seen.kind];
  // Typologie nesmí nahradit výslovný materiál z OSM.
  // Drážky plechu patří na šikmou střechu, na ploché leží hladký pás nebo štěrk.
  const surface = b.rm?.trim() ? undefined : canopy ? (area >= 300 && !b.rc && roofShape === 'flat' ? 'membrane' : undefined) : flatCover(kind, roofShape) ?? (roofShape === 'flat' && covering === 'metal' ? 'membrane' : undefined);
  const mean = seen ? roofShape === 'flat' ? seen.flat : seen.pitched : surface === 'gravel' ? '#a59f92' : surface === 'membrane' ? '#737674'
    : covering === 'metal' ? FLAT_ROOF : covering === 'slate' ? '#555b65' : covering === 'copper' ? '#5f8f7d' : ROOFS[Math.floor(hash01(b.id + 7) * ROOFS.length)];
  const roof = academy || b.id === BARRACKS ? '#595b62' : b.id === LAZANSKY ? '#45474c' : b.id === SMETANA ? SMETANA_ROOF
    : b.id === BLACK_EAGLE ? '#a75240' : profile?.roof ?? (b.rc ? osmRoofColour(b.id, b.rc, mean) : mean);
  return { facade, roof, roofShape, covering, surface, area, kind, hallRise };
}

/** počet losů výzdoby, viz GeoArrays.houses */
const HOUSE_DRAWS = 19;

/** rostoucí bufery */
class Builder {
  caps: CapRange[] = [];
  flat: FlatBox[] = [];
  roofs: RoofDetail[] = [];
  houses: number[] = [];
  steps: number[] = [];
  /** první vrchol právě stavěného domu */
  houseStart = 0;
  /** Jen živá LOD0 síť nese údaj pro přepnutí Ultra za běhu. */
  facadePlinth = false;
  /** Trojice XYZ pro horní trojúhelníky střech; vyplňuje se jen pro kolizní podklad. */
  readonly roofSupport: number[] = [];
  party?: PartyWalls;
  passageLimits?: readonly [number, number];
  private passageFacade?: Uint16Array;
  private readonly passageCuts: number[] = [];
  private readonly passageRuns = new WeakMap<readonly PassageFacadeCut[], readonly [number, number]>();
  passageRun(cuts?: readonly PassageFacadeCut[]): readonly [number, number] | undefined {
    if (!cuts?.length) return undefined;
    const existing = this.passageRuns.get(cuts);
    if (existing) return existing;
    const range = [this.passageCuts.length / 4, cuts.length] as const;
    for (const cut of cuts) this.passageCuts.push(cut.lo, cut.hi, cut.top0, cut.top1);
    this.passageRuns.set(cuts, range);
    return range;
  }
  /** podoby portálů do dálky v těle domů a jejich vrcholy; jen u dlaždic, které kreslí i podobu zblízka */
  far?: { x: number; y: number; z: number; v0: number; v1: number }[];
  pos = new Float32Array(3072); nor = new Float32Array(3072); col = new Uint8Array(3072); ext = new Float32Array(4096);
  idx = new Uint32Array(4096);
  v = 0; i = 0;
  constructor(private readonly collectRoofSupport = false) {}
  private r = 0; private g = 0; private b = 0;
  setColor(c: Color): void { this.r = Math.round(c.r * 255); this.g = Math.round(c.g * 255); this.b = Math.round(c.b * 255); }
  private grow(): void {
    const n = this.pos.length * 2;
    const g = <T extends Float32Array | Uint8Array | Uint16Array>(a: T, C: new (n: number) => T, size = n): T => { const o = new C(size); o.set(a); return o; };
    this.pos = g(this.pos, Float32Array); this.nor = g(this.nor, Float32Array); this.col = g(this.col, Uint8Array); this.ext = g(this.ext, Float32Array, (n / 3) * 4);
    if (this.passageFacade) this.passageFacade = g(this.passageFacade, Uint16Array, this.ext.length / 2);
  }
  /** další vrcholy patří domu `id` */
  house(id: number): void {
    this.houseStart = this.v;
    const draw = id === LAZANSKY || id === WIEHL || id === SMETANA ? -1 : Math.floor(hash01(id + 11) * HOUSE_DRAWS), last = this.houses.length - 2;
    if (last >= 0 && this.houses[last] === this.v) this.houses[last + 1] = draw;
    else if (last < 0 || this.houses[last + 1] !== draw) this.houses.push(this.v, draw);
  }
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, e0: number, e1: number, e2: number, e3 = 0): number {
    if ((this.v + 1) * 3 > this.pos.length) this.grow();
    const o = this.v * 3;
    this.pos[o] = x; this.pos[o + 1] = y; this.pos[o + 2] = z;
    this.nor[o] = nx; this.nor[o + 1] = ny; this.nor[o + 2] = nz;
    this.col[o] = this.r; this.col[o + 1] = this.g; this.col[o + 2] = this.b;
    const q = this.v * 4;
    this.ext[q] = e0; this.ext[q + 1] = e1; this.ext[q + 2] = e2; this.ext[q + 3] = e3;
    if (this.passageLimits) {
      this.passageFacade ??= new Uint16Array(this.ext.length / 2);
      this.passageFacade.set(this.passageLimits, q / 2);
    } else this.passageFacade?.fill(0, q / 2, q / 2 + 2);
    return this.v++;
  }
  tri(a: number, b: number, c: number): void {
    if (this.i + 3 > this.idx.length) { const o = new Uint32Array(this.idx.length * 2); o.set(this.idx); this.idx = o; }
    this.idx[this.i++] = a; this.idx[this.i++] = b; this.idx[this.i++] = c;
  }
  /** Stěnu zapsanou od vrcholu `v0` a indexu `i0` rozdělí podle polí ve vodě. */
  flood(v0: number, i0: number, cells: readonly FloodCell[], base: number): void {
    const at = (i: number): FloodCorner => ({ x: this.pos[3 * i], y: this.pos[3 * i + 1], z: this.pos[3 * i + 2],
      u: this.ext[4 * i], v: this.ext[4 * i + 1], w: this.ext[4 * i + 2], pack: this.ext[4 * i + 3] });
    const nx = this.nor[3 * v0], ny = this.nor[3 * v0 + 1], nz = this.nor[3 * v0 + 2];
    // dva trojúhelníky jednoho obdélníku se dělí najednou, úhlopříčka by přidala další dílky
    const faces: number[][] = [];
    for (let i = i0; i < this.i; i += 3) {
      const [a, b, c, d, e, f] = this.idx.subarray(i, i + 6);
      if (i + 3 < this.i && a === d && (f === b || e === c)) { faces.push(f === b ? [a, e, b, c] : [a, b, c, f]); i += 3; } else faces.push([a, b, c]);
    }
    const polys = faces.map(face => ({
      vertices: face.map(at),
      limits: this.passageFacade?.slice(face[0] * 2, face[0] * 2 + 2),
    }));
    this.v = v0; this.i = i0;
    for (const { vertices, limits } of polys) for (const p of splitFlooded(vertices, cells, base)) {
      this.passageLimits = limits && (limits[0] || limits[1]) ? [limits[0], limits[1]] : undefined;
      const ids = p.map((c) => this.vert(c.x, c.y, c.z, nx, ny, nz, c.u, c.v, c.w, c.pack));
      for (let k = 2; k < ids.length; k++) this.tri(ids[0], ids[k - 1], ids[k]);
    }
    this.passageLimits = undefined;
  }
  // Volná složka u šikmých střech nese výšku nad okapem.
  roofSnow(start: number, eave: number): void {
    for (let i = start; i < this.v; i++) {
      const o = 3 * i, n = this.nor[o + 1], w = 4 * i + 3;
      if (n > 0.3 && n < 0.999 && this.ext[w] === 0) this.ext[w] = -1 - Math.max(0, this.pos[o + 1] - eave);
    }
  }
  supportTriangle(a: number, b: number, c: number): void {
    if (!this.collectRoofSupport) return;
    const i = a * 3, j = b * 3, k = c * 3;
    this.roofSupport.push(this.pos[i], this.pos[i + 1], this.pos[i + 2],
      this.pos[j], this.pos[j + 1], this.pos[j + 2],
      this.pos[k], this.pos[k + 1], this.pos[k + 2]);
  }
  // LOD1 nemá pohyblivou příponu. Sdílíme jen bitově shodné vrcholy
  // jednoho domu po zapsání všech příznaků okna, bez změny pořadí líců.
  indexLod(start: number, first: number): void {
    const seen = new Map<string, number>();
    const remap = new Uint32Array(this.v - start);
    const pos = new Uint32Array(this.pos.buffer), nor = new Uint32Array(this.nor.buffer);
    const ext = new Uint32Array(this.ext.buffer);
    let next = start;
    for (let i = start; i < this.v; i++) {
      const j = i * 3, k = i * 4;
      const key = [pos[j], pos[j + 1], pos[j + 2], nor[j], nor[j + 1], nor[j + 2],
        this.col[j], this.col[j + 1], this.col[j + 2], ext[k], ext[k + 1], ext[k + 2], ext[k + 3]].join();
      let dst = seen.get(key);
      if (dst === undefined) {
        dst = next++;
        seen.set(key, dst);
        if (dst !== i) {
          for (const attr of [pos, nor, this.col]) attr.copyWithin(dst * 3, j, j + 3);
          ext.copyWithin(dst * 4, k, k + 4);
        }
      }
      remap[i - start] = dst;
    }
    for (let i = first; i < this.i; i++) this.idx[i] = remap[this.idx[i] - start];
    this.v = next;
  }

  /** detailStart = začátek detailů na konci indexu */
  finish(detailStart = this.i, groupCaps = true): GeoArrays | null {
    if (!this.i) return null;
    const n = this.v * 3;
    const position = this.pos.slice(0, n);
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let k = 0; k < n; k += 3) {
      const x = position[k], y = position[k + 1], z = position[k + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
    let r2 = 0;
    for (let k = 0; k < n; k += 3) r2 = Math.max(r2, (position[k] - cx) ** 2 + (position[k + 1] - cy) ** 2 + (position[k + 2] - cz) ** 2);
    const index = this.v > 65535 ? this.idx.slice(0, this.i) : Uint16Array.from(this.idx.subarray(0, this.i));
    // Jen přesun indexů základních střech: jejich počet se nemění, přípona fasád zůstává na původních offsetech.
    const caps = groupCaps && this.caps.length ? packRoofCaps(index, this.caps) : null;
    return {
      ...(caps ? { capLevels: caps.levels } : {}),
      ...(this.flat.length ? { flat: this.flat } : {}),
      ...(this.roofs.length ? { roofs: this.roofs } : {}),
      ...(this.houses.length ? { houses: this.houses } : {}),
      ...(this.steps.length ? { steps: this.steps } : {}),
      ...(this.passageFacade ? { passageFacade: { ranges: this.passageFacade.slice(0, this.v * 2), cuts: Float32Array.from(this.passageCuts) } } : {}),
      position, normal: this.nor.slice(0, n), color: this.col.slice(0, n), extra: this.ext.slice(0, this.v * 4),
      index: caps?.packed ?? index,
      sphere: [cx, cy, cz, Math.sqrt(r2)],
      ...(detailStart < this.i ? { detail: { start: detailStart, box: [x0, y0, z0, x1, y1, z1] } } : {}),
    };
  }
}

const tmpC = new Color();
const tmpR = new Color();

const BALCONY_SLAB = new Color('#c7c1af'), BALCONY_PARAPET = new Color('#9d9a8b');

/** domy, které místo hranolu z OSM kreslí vlastní model portálu; druhý pilíř portiku se jen vynechá */
const PORTALS = new Map<number, { add: typeof addRichterPortico; at: { x: number; y: number; z: number }; /** mříž má v Ultra jemnější podobu */ rings?: boolean }>([
  [INSURANCE_PORTAL, { add: addInsurancePortal, at: INSURANCE_CENTRE }],
  [RICHTER_PORTICO[0], { add: addRichterPortico, at: RICHTER_CENTRE }],
  [SCHIER_PORTAL, { add: addSchierPortal, at: SCHIER_CENTRE, rings: true }],
  [SAXON_PORTAL, { add: addSaxonPortal, at: SAXON_CENTRE }],
]);
const isPortal = (id: number): boolean => PORTALS.has(id) || RICHTER_PORTICO.includes(id);
const portalAt = ({ rec, base }: PlacedBuilding): { x: number; y: number; z: number } => { const c = PORTALS.get(rec.id)!.at; return { x: c.x, y: base + c.y, z: c.z }; };

/** Kde po řazení do pásů skončily podoby do dálky; trojice poznají podle vrcholů. */
function farSlots(index: ArrayLike<number>, end: number, parts: readonly { x: number; y: number; z: number; v0: number; v1: number }[]): FarSlot[] {
  return parts.map(({ x, y, z, v0, v1 }) => {
    const runs: [number, number][] = [];
    for (let i = 0; i < end; i += 3) if (index[i] >= v0 && index[i] < v1) {
      const last = runs.at(-1);
      if (last && last[0] + last[1] === i) last[1] += 3; else runs.push([i, 3]);
    }
    return { x, y, z, runs };
  });
}

/** Přídavky mají vlastní rozsahy na konci indexu kvadrantu. */
function addFacadeDetails(gb: Builder, info: PlacedBuilding, ranges: NearRange[] | null, eaves?: (number | undefined)[][]): void {
  if (info.rec.id === MORZIN) return;
  if (info.rec.id === BARRACKS || info.rec.id === JOSEPH || info.rec.id === LETNA_CHATEAU || info.rec.id === BURGRAVE) return;
  if (tollhousePart(info.rec.id)) {
    if (ranges) {
      // Společný střed drží terasu, průčelí i schody ve stejné úrovni.
      const [x,z] = tollPoint(8,0), start = gb.i, first = gb.v;
      drawTollhouse(gb,info.rec.id,undefined,'shadow');
      const shadowCount = gb.i-start;
      drawTollhouse(gb,info.rec.id,undefined,'detail');
      ranges.push({x,y:4,z,start,count:gb.i-start,shadowCount,fade:[first,gb.v-first]});
    }
    return;
  }
  const { rec } = info;
  if (isVinohradyTheatre(rec.id) || isFlorencMuseum(rec.id) || isAntonin(rec.id) || rec.id === BURGRAVE_WALL || rec.id === PRACHARNA || strakaDome(rec) || isPetrinChurch(rec.id)) return;
  const portal = PORTALS.get(rec.id)?.add, at = portal && portalAt(info);
  if (portal && at) {
    const start = gb.i;
    portal(gb, info.base, 'near');
    ranges?.push({ ...at, start, count: gb.i - start });
    if (PORTALS.get(rec.id)!.rings) for (const ultra of ranges ? [false, true] : [false]) {
      const from = gb.i;
      portal(gb, info.base, ultra ? 'fine' : 'plain');
      ranges?.push({ ...at, start: from, count: gb.i - from, ultra });
    }
    return;
  }
  if (isCastle(rec.id)) {
    for (const { tris, ...at } of castleRounds(rec.id)) { const start = gb.i; writeCastle(gb, tris, undefined, false, info.streetHeight); ranges?.push({ ...at, start, count: gb.i - start, ultra: true }); }
    return;
  }
  // arkýř do ulice; nad podloubím ne (krakorec by zasahoval do oblouků)
  if (info.orielEdge !== undefined && !masonryWalls(info) && !info.arcades?.some((s) => s.edge === info.orielEdge)) {
    const p = rec.p, n = p.length / 2, i = info.orielEdge, j = (i + 1) % n;
    const ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1], len = Math.hypot(bx - ax, bz - az);
    const sg = ringArea(p) > 0 ? 1 : -1;
    const st = buildingStyle(rec), facade = tmpC.set(st.facade), roofCol = tmpR.set(st.roof);
    // Arkýř zůstává u původních řad oken i po výměně střechy.
    const eave = info.iprRoof && (rec.id === 5912240 || rec.id === 30249558 || rec.id === 30092185 ||
      rec.id === 640315982 || rec.id === 27820578 || rec.id === 34114711)
      ? info.top - pitchedRoofH(rec, st.area) : eaves?.[0][i] ?? eaveOf(info, st);
    const start = gb.i;
    if (!surveyedCornerCode(modernFacadeProfile(rec.id)?.code ?? 0, true, ax, az, bx, bz)) addOriel(gb, ax, az, bx, bz, (sg * (bz - az)) / len, (-sg * (bx - ax)) / len, info.base, eave, hash01(rec.id * 13 + 1), facade, roofCol);
    if (gb.i > start) ranges?.push({ x: (ax+bx)/2, z: (az+bz)/2, y: info.base+ORIEL_Y, start, count: gb.i-start });
  }
  for (const { p, y, attached } of info.balconies ?? []) {
    const start = gb.i, sign = Math.sign(ringArea(p));
    gb.setColor(BALCONY_SLAB);
    capPolygon(gb, p, [], y, 0);
    capPolygon(gb, p, [], y - 0.18, 0, true);
    let x = 0, z = 0;
    for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length, ax = p[i], az = p[i + 1], bx = p[j], bz = p[j + 1];
      x += ax; z += az;
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.02 || (attached && i === 0)) continue;
      const nx = sign * (bz - az) / len, nz = sign * (ax - bx) / len;
      const face = (lo: number, hi: number, inset: number, dir: number) => {
        const a = ax-nx*inset, b = bx-nx*inset, c = az-nz*inset, d = bz-nz*inset;
        wallQuad(gb, [a,lo,c], [b,lo,d], [b,hi,d], [a,hi,c], dir*nx, 0, dir*nz, PLAIN);
      };
      gb.setColor(BALCONY_SLAB);
      face(y - 0.18,y,0,1);
      gb.setColor(BALCONY_PARAPET);
      face(y,y + 0.95,0,1);
      face(y,y + 0.95,0.08,-1);
      wallQuad(gb, [ax,y + 0.95,az], [bx,y + 0.95,bz], [bx-nx*0.08,y + 0.95,bz-nz*0.08], [ax-nx*0.08,y + 0.95,az-nz*0.08], 0, 1, 0, PLAIN);
    }
    ranges?.push({ x: x/(p.length/2), z: z/(p.length/2), y, start, count: gb.i-start });
  }
}

/** LOD0: plný detail budov jedné dlaždice */
export function buildTileGeometry(list: PlacedBuilding[], hidden: (b: BuildingRec) => boolean): GeoArrays | null {
  const gb = new Builder();
  // Bez polohy dlaždice: výjimky vázané na dlaždici tu neplatí.
  const eaves = (info: PlacedBuilding) => ownEaves(info, NaN, NaN);
  const shared = wallPlan(list.filter((info) => !hidden(info.rec)), NaN, NaN);
  list = list.filter((info) => !shared.hidden.has(info));
  for (const info of list) if (!hidden(info.rec)) addBuilding(gb, info, false, false, false, eaves(info), shared.cuts.get(info), lowerWing(info, list));
  // jemné pasy Hradu jsou jen pro Ultra a bez rozsahů by se kreslily vždy
  for (const info of list) if (!hidden(info.rec) && !isCastle(info.rec.id)) addFacadeDetails(gb, info, null, info.orielEdge === undefined ? undefined : eaves(info));
  return gb.finish();
}

/**
 * LOD0 dlaždice po kvadrantech (jako silnice): budova patří do kvadrantu podle středu obálky obrysu.
 * Menší meshe = účinnější frustum culling v hlavním i stínovém průchodu (stínová kamera pokrývá jen ±90 m
 * kolem hráče, celá 500m dlaždice by se do stínové mapy kreslila vždy celá). Pořadí: [x0z0, x1z0, x0z1, x1z1].
 * Korunní římsy leží na konci indexu (`detail`): zblízka se přikreslí delším rozsahem, bez dalšího draw callu.
 */
export function buildTileQuadrants(list: PlacedBuilding[], hidden: (b: BuildingRec) => boolean, midX: number, midZ: number, terrain?: TerrainData, fenceTerrain = terrain): (GeoArrays | null)[] {
  const quads: PlacedBuilding[][] = [[], [], [], []], shared = wallPlan(list.filter((info) => !hidden(info.rec)), midX, midZ);
  for (const info of list) {
    if (hidden(info.rec) || shared.hidden.has(info)) continue;
    const p = info.rec.whole ?? info.rec.p;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let k = 0; k < p.length; k += 2) { const x = p[k], z = p[k + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    quads[((x0 + x1) / 2 >= midX ? 1 : 0) + ((z0 + z1) / 2 >= midZ ? 2 : 0)].push(info);
  }
  // Jen ověřené středy dlaždic Truhlářské, Nerudovy, Žitné, Václavského náměstí, Washingtonovy a Josefova.
  const reduceWalls = (midZ === -250 && (midX === 750 || midX === -1750 || midX === -250)) ||
    (midX === 250 && (midZ === 1250 || midZ === 750)) ||
    (midX === 750 && midZ === 750);
  const keepCornice = (b: PlacedBuilding) => keepsCornice(b.rec.id, midX, midZ);
  // Pouze společné stěny uvnitř jedné aktivní sítě. Na Kampě
  // a Strahově ponecháme vodorovné kryty v původním pořadí.
  const sharedFills = midZ === 250 && (midX === -1250 || midX === -750 || midX === -2250);
  const senovazneTile = midX === 750 && midZ === 250;
  const josefov = midX === -250 && midZ === -250 && list.some(b => b.iprRoof && b.rec.id === 30123528);
  const continuousTile = !!terrain && (senovazneTile || (midX === -1250 && midZ === 250) || ((midX === -1750 || midX === -1250 || midX === -250) && midZ === -250));
  const partyWalls = sharedFills || senovazneTile || continuousTile ||
    midX === -250 && midZ === -250 && list.some(b => b.iprRoof && b.rec.id === 27820691);
  // Obě části Nerudovy: domy v řadě sdílejí zdi i štíty, zakryté výplně pod střechou souseda se nekreslí.
  const nerudova = midZ === -250 && (midX === -1750 || midX === -1250);
  return quads.map((q, quadrant) => {
    if (!q.length) return null;
    const gb = new Builder();
    gb.facadePlinth = true;
    gb.far = [];
    const courtBlock = midX === -1250 && midZ === -250 &&
      q.some(b => b.rec.id === NERUDOVA_COURT && b.iprRoof);
    // Redukce pouze v síti s aktivním prostorovým pláštěm.
    const shell = q.some(info => info.iprRoof && shellEnd(info.rec.id));
    const continuous = continuousTile || (!!terrain && shell);
    if ((partyWalls || continuous) && q.some(info => info.iprRoof)) {
      gb.party = new PartyWalls(midZ === 250 || continuous ? terrain : undefined,
        (sharedFills || continuous) && !!terrain, continuous, josefov || (midX === -1250 && midZ === 250) || nerudova);
    }
    const walls = reduceWalls ? new IprWallReduction() : undefined;
    // Na Tržišti patří i vodorovné výplně mezi kryty. Tělo nadále
    // používá prostorové pásy Tržiště, nikoli dělení podle hustoty.
    const caps = midX === -1250 && sharedFills && gb.party ? new IprWallReduction() : walls;
    for (const info of q) {
      const i = gb.i, v = gb.v;
      gb.house((info.host ?? info).rec.id);
      // Na svahu u sv. Prokopa by nové dělení celé výšky utopilo část
      // oken prvního patra v parteru. Dům nemá pochozí římsu.
      const keepWindows = KEEP_WINDOWS.get(info.rec.id) === `${midX},${midZ}`;
      const market = midX === -1250 && midZ === 250;
      addBuilding(gb, info, keepCornice(info) || keepWindows,
        senovazneTile || market || courtBlock || shell || (midX === 750 && midZ === 750) || (midX === -250 && midZ === -250), market || courtBlock || josefov, ownEaves(info, midX, midZ), shared.cuts.get(info), lowerWing(info, list));
      // Wiehlovo průčelí je společné oběma sítím. Vodorovné kryty oddělíme,
      // tělo necháme ve stejných sloupcích jako před načtením IPR.
      if (info.iprRoof && caps) (info.rec.id === WIEHL ? new IprWallReduction() : caps).add(gb, i, v);
    }
    let bars: ReturnType<typeof strakaFenceMesh> | undefined;
    if (fenceTerrain && midX === -750 && ((midZ === -250 && quadrant === 1) || (midZ === -750 && quadrant === 3))) {
      gb.house(STRAKA);
      bars = strakaFenceMesh(gb, midZ === -750, (x,z) => sampleHeight(fenceTerrain,x,z));
    }
    const start = gb.i;
    for (const info of q) {
      gb.house((info.host ?? info).rec.id);
      addCornices(gb, info, keepCornice(info));
    }
    const ranges: NearRange[] = [];
    if (bars) {
      gb.house(STRAKA);
      for (const {x,y,z,draw} of bars) {
        const first = gb.i;
        draw();
        ranges.push({x,y,z,start:first,count:gb.i-first});
      }
    }
    for (const info of q) {
      gb.house((info.host ?? info).rec.id);
      addFacadeDetails(gb, info, ranges, info.orielEdge === undefined ? undefined : ownEaves(info, midX, midZ));
    }
    // Oba jižní kvadranty u hranice v Nerudově: římsy drží konec rozsahu a viditelný
    // kryt na začátku by zablokoval ořez od jihu. Kryty proto ponecháme
    // v těle domů. Jejich vrcholy se započtou do obálek pásů i pro stíny.
    const nerudovaSouth = midZ === -250 &&
      ((midX === -1250 && quadrant === 2) || (midX === -1750 && quadrant === 3)) &&
      q.some(info => info.iprRoof);
    // Na Senovážném náměstí se bloky táhnou šikmo. V protilehlých
    // kvadrantech řadíme do stejných pásů i kryty, aby nedržely začátek rozsahu.
    const senovazne = midX === 750 && midZ === 250 && quadrant <= 2 &&
      q.some(info => info.iprRoof);
    // V severozápadním bloku Truhlářské patří vodorovné kryty
    // do stejného šikmého pásu jako jejich fasády.
    const truhlarskaWest = midX === 750 && midZ === -250 && quadrant === 0 && q.some(info => info.iprRoof);
    const geo = gb.finish(start, !nerudovaSouth && !senovazne && !truhlarskaWest);
    if (geo) {
      const wiehl = q.find(info => info.rec.id === WIEHL);
      if (wiehl) geo.wiehlJoins = wiehl.iprRoof?.joins ?? [];
      if (ranges.length) geo.near = ranges;
      gb.party?.reduce(geo);
      // Východní část navíc na koncích rozsahu vynechá jednotlivé trojice celé mimo záběr, stejně jako Josefov.
      if (nerudova && midX === -1250 && q.some(info => info.iprRoof)) geo.trimEnds = true;
      // Severozápad obou částí Nerudovy. Vlevo od rozhraní řadíme
      // šikmé pásy od jihu, vpravo od východu podle směru bloků.
      if (midZ === -250 && quadrant === 0 && (midX === -1750 || midX === -1250) && q.some(info => info.iprRoof)) {
        geo.strips = packSlantedStrips(geo, midX === -1750 ? 2 : 3, 8, 1 / 2);
      } else if (midX === -750 && midZ === -250 && quadrant === 2 && q.some(info => info.iprRoof)) {
        // Jihozápad Klárova. Zástavbu mezi řekou a svahem řadíme od severu.
        geo.strips = packSlantedStrips(geo, 1, 8, 0);
      } else if (truhlarskaWest) geo.strips = packSlantedStrips(geo, 0, 8, 1 / 4);
      // Východní část Nerudovy má kratší bloky, řadíme je v užších pásech.
      else if (nerudovaSouth && midX === -1250) geo.strips = packNerudovaSouth(geo);
      else if (nerudovaSouth) geo.strips = packTrzisteStrips(geo, 2);
      else if (midX === -1250 && midZ === -250 && (quadrant === 1 || quadrant === 3) && q.some(info => info.iprRoof)) {
        geo.strips = packNerudovaEast(geo, quadrant);
      } else if (senovazne) {
        geo.strips = quadrant === 0 ? packSlantedStrips(geo, 0, 4, 1 / 8, 'west')
          : quadrant === 1 ? packSlantedStrips(geo, 1, 16, 5 / 4) : packSlantedStrips(geo, 2, 4, 7 / 6, 'slope');
      } else if (midX === -750 && midZ === 250 && quadrant === 3 && q.some(info => info.iprRoof)) {
        geo.strips = packSlantedStrips(geo, 0, 8, 1 / 2);
      } else if (midX === 750 && midZ === 750 && quadrant === 1 && q.some(info => info.iprRoof)) {
        geo.strips = packSlantedStrips(geo, 3, 8, 0);
      }
      else if (midX === 250 && midZ === 1250 && quadrant === 1 && q.some(info => info.iprRoof)) {
        // Severovýchod Žitné řadíme od východu podle úhlopříčky bloku.
        geo.strips = packSlantedStrips(geo, 3, 8, 1);
      } else if (midX === 750 && midZ === -250 && quadrant >= 2 && q.some(info => info.iprRoof)) {
        // V jižní části Truhlářské jsou kryty zvlášť, těla domů v šikmých pásech od jihu.
        geo.strips = packSlantedStrips(geo, 2, quadrant === 3 ? 8 : 16, 1 / 4);
      } else if (walls && midX === -250 && midZ === -250 && q.some(info => info.iprRoof)) {
        if (josefov) geo.trimEnds = true;
        geo.strips = packJosefovStrips(geo, walls, midX, midZ, quadrant);
      } else if (midX === 250 && midZ === 250 && (quadrant === 1 || quadrant === 3) && q.some(info => info.iprRoof)) {
        // Oba východní bloky sdílejí oblast hranice s jihozápadním.
        geo.strips = packBoundary(geo, quadrant, [-25, 337.5, 40, 75],
          quadrant === 1 ? 1 : 2, quadrant === 1 ? 0 : -3 / 8, 4, 4);
      } else if (midX === 250 && midZ === 250 && quadrant === 2 && q.some(info => info.iprRoof)) {
        // Přesahy na sever od hranice kvadrantu necháme v šikmých pásech.
        // V odvrácené předponě by při nízkém slunci držely i celý blok mezi nimi a náměstím.
        geo.strips = packBoundary(geo, 2, [-25, 337.5, 40, 75], 2, -1 / 4, 4, 4, { minZ: midZ });
      } else if (midX === 250 && midZ === 250) {
        const from = quadrant === 1 ? 'north' : quadrant === 2 ? 'south' : quadrant === 3 ? 'east' : undefined;
        geo.strips = packCentreStrips(geo, from && q.some(info => info.iprRoof) ? from : undefined);
      } else if ((midX === -1250 || midX === -250) && midZ === 250 && q.some(info => info.iprRoof)) {
        // I na jihozápadě Tržiště lze seskupit odvrácené líce vůči stejnému kvádru.
        geo.strips = midX === -250 ? packRytirskaStrips(geo, quadrant)
          : quadrant !== 0 ? packTrzisteEast(geo, quadrant) : packTrzisteStrips(geo, quadrant);
      } else geo.strips = walls ? walls.pack(geo, midX, midZ) : packBuildingStrips(geo);
      // Na jihozápadě Petřína a Nerudovy sahají římsy přes několik bloků. Řadíme
      // pouze pevnou příponu, výběr pohyblivých detailů indexy přepisuje.
      const detailBands = (midX === -1750 && midZ === 250) || (midX === -1250 && midZ === -250);
      if (detailBands && quadrant === 2 && q.some(info => info.iprRoof) &&
          geo.strips && geo.detail && !ranges.length) {
        // V Nerudově postupujeme od severu, na Petříně od jihu.
        geo.detailStrips = packRange(geo, geo.detail.start, geo.index.length, midX === -1250 ? 1 : 2, 8, 0);
      }
    }

    if (geo?.backFaceBox && josefov) {
      packBackBands(geo, quadrant === 1 ? [0, -1 / 4] : undefined);
    } else if (geo?.backFaceBox && midX === -1250 && midZ === 250 && (quadrant === 1 || quadrant === 3)) {
      // Husté východní bloky ponechají delší souvislé pásy i mimo kvádr.
      packBackBands(geo, quadrant === 1 ? [2, 1 / 2] : [0, -1 / 4], 32);
    }

    // Pevné římsy před proměnlivou příponou. Pohyblivá část používá
    // původní rozsahy, její indexy se při změně vzdálenosti přepisují.
    const west = midX === -1250 && quadrant === 0;
    if (midZ === 250 && (west || midX === 250 && quadrant === 2) &&
        geo?.detail && q.some(info => info.iprRoof)) {
      geo.detailStrips = packRange(geo, geo.detail.start, ranges[0]?.start ?? geo.index.length,
        west ? 2 : 1, 8, -1 / 2, 4);
    }
    if (geo && gb.far.length) geo.far = farSlots(geo.index, geo.detail?.start ?? geo.index.length, gb.far);
    return geo;
  });
}

/** výška valbové nebo sedlové střechy běžného domu nad okapem: změřená (IPR), jinak odhad z půdorysu */
function pitchedRoofH(rec: Pick<LodBuilding, 'id' | 'h' | 'p' | 'fixedTop' | 'rise'> & { holes?: ArrayLike<number>[] }, area: number): number {
  if (rec.rise === 0) return 0;
  const share = hipShare(rec, area), wings = share < 1 ? wingsOf(rec) : null;
  if (wings) {
    // střecha po křídlech dojde do kóty domu celá; sklon drží stejnou mez jako u běžné valby
    // Krátké valby nároží Na Struze mají doložený strmější sklon.
    const steep = wings.depth * (rec.id === GOETHE_BANK && rec.fixedTop ? 1.35 : 1.1);
    return rec.rise !== undefined ? Math.min(rec.rise, rec.h * MAX_RISE, steep) : Math.min(7, rec.h * 0.4, steep, roofInset(rec.p, area) * 1.1);
  }
  return plainRoofH(rec, area, share);
}

/** výška valbové střechy bez křídel, `share` = použitelný podíl odsazení hřebene */
function plainRoofH(rec: Pick<LodBuilding, 'h' | 'p' | 'fixedTop' | 'rise'>, area: number, share: number): number {
  // Dům se známou kótou v ní končí i s nižší střechou: zvedne se okap a sklon zůstane. Když střecha nejde posadit, je plochý.
  const lower = rec.fixedTop ? share : 1;
  if (!lower) return 0;
  const usual = roofInset(rec.p, area) * 1.1 * lower;
  // Změřená výška platí beze změny, jen když se hřeben vejde celý. Blíž u okraje by z ní vyšla téměř svislá střecha.
  if (rec.rise !== undefined) return Math.min(rec.rise, rec.h * MAX_RISE, lower < 1 ? usual : Infinity);
  return Math.min(7 * lower, rec.h * 0.4 * lower, usual);
}

/** Skutečná výška střechy LOD0, sdílená s prvky připevněnými na fasádu. */
export function facadeRoofHeight(rec: PlacedBuilding['rec'], st = buildingStyle(rec),
  hallRidge = st.hallRise ? blockRidge(rec.p, 0, ringArea(rec.p) > 0) : null): number {
  const shape = st.roofShape;
  if (APEX_ROOFS.has(shape) && !rec.holes?.length) {
    return Math.max(1.5, Math.min(shape === 'spire' ? rec.h * 0.5 : rec.h * 0.32,
      Math.sqrt(st.area) * (shape === 'dome' || shape === 'onion' || shape === 'round' ? 0.55 : 1.2), 35));
  }
  return shape !== 'flat' && rec.h > 6 ? (hallRidge ? st.hallRise : pitchedRoofH(rec, st.area)) : 0;
}

/** okap zděného domu se šikmou střechou (domy s facadeStyle > 0: nejsou to kostely ani části nad zemí) */
function eaveOf(info: PlacedBuilding, st: ReturnType<typeof buildingStyle>): number {
  return info.iprRoof?.eave ?? info.top - pitchedRoofH(info.rec, st.area);
}

/** nejvyšší podíl změřené střechy na výšce domu, ať pod okapem zbude přízemí */
const MAX_RISE = 0.6;

/** zkoušené podíly odsazení hřebene; dům se známou kótou má místo ploché střechy radši nízkou (desítky cm) s podobným sklonem */
const HIP_SHARES = [1, 0.5, 0.25], KNOWN_SHARES = [...HIP_SHARES, 0.1, 0.05];
// Ověřené střechy v centru. Vynechaný zářez jinak překryje sousední dům.
const KEEP_ROOF_EAVES = new Set([74161, 86177, 4460726, 27859067, 86175]);
const keepRoofEaves = (id?: number): boolean => id !== undefined && KEEP_ROOF_EAVES.has(id);
type HipRec = { id?: number; p: ArrayLike<number>; holes?: ArrayLike<number>[]; fixedTop?: true };
/** Podíl se hledá nad všemi dvojicemi hran a výšku střechy čte víc částí stavby, proto se pamatuje. */
const hipShares = new WeakMap<object, { p: ArrayLike<number>; share: number }>();

function hipRings(rec: HipRec, d: number): number[][] | null {
  const orig = [rec.p, ...(rec.holes ?? [])], inner = orig.map((r, i) => insetRing(r, i ? -d : d));
  return inner.every((r): r is number[] => r !== null) && insetValid(orig, inner) ? inner : null;
}

/** největší použitelný podíl odsazení hřebene, 0 = obrys střechu neunese */
function hipShare(rec: HipRec, area: number): number {
  const known = hipShares.get(rec);
  if (known?.p === rec.p) return known.share;
  const d = roofInset(rec.p, area);
  const share = (rec.fixedTop ? KNOWN_SHARES : HIP_SHARES).find(f => hipRings(rec, d * f)) ?? 0;
  hipShares.set(rec, { p: rec.p, share });
  return share;
}

/** nejvzdálenější hřeben od okapu (m); širší dům má nahoře vodorovnou plochu */
const WING_DEPTH = 7;
const wingRoofs = new WeakMap<object, { p: ArrayLike<number>; roof: WingRoof | null }>();
/** střecha po křídlech pro obrys, do kterého se odsazený hřeben celý nevejde */
function wingsOf(rec: HipRec): WingRoof | null {
  const known = wingRoofs.get(rec);
  if (known?.p === rec.p) return known.roof;
  const roof = wingRoof([rec.p, ...(rec.holes ?? [])], WING_DEPTH, keepRoofEaves(rec.id));
  wingRoofs.set(rec, { p: rec.p, roof });
  return roof;
}

/**
 * Výška hřebene nad okapem za hranou `edge` vnějšího obrysu; mimo střechu po křídlech je to celá střecha. Kde by obrys
 * nesl jen nízkou valbu, je průčelí úzké nebo členité a štít nemá mít: 0.
 */
export function gableRidge(rec: HipRec & Pick<LodBuilding, 'h' | 'p' | 'fixedTop' | 'rise'>, area: number, edge: number, roofH: number): number {
  const share = hipShare(rec, area), wings = roofH > 0 && share < 1 ? wingsOf(rec) : null;
  if (!wings) return roofH;
  if (plainRoofH(rec, area, share) < 2.5) return 0;
  const p = rec.p, i = edge * 2, j = (i + 2) % p.length;
  let depth = 0;
  // okap může být delší než hrana (vynechané zuby) a vede proti směru obrysu
  for (const { eave: [ax, az, bx, bz], points } of wings.faces) {
    const len = Math.hypot(bx - ax, bz - az), off = (k: number) => Math.abs((p[k] - ax) * (bz - az) - (p[k + 1] - az) * (bx - ax)) / len;
    const at = ((p[i] + p[j]) / 2 - ax) * (bx - ax) / len + ((p[i + 1] + p[j + 1]) / 2 - az) * (bz - az) / len;
    if (off(i) < 1 && off(j) < 1 && at > 0 && at < len) depth = Math.max(depth, ...points.map(q => q[2]));
  }
  return roofH * depth / wings.depth;
}

const plainHips = new WeakMap<object, { p: ArrayLike<number>; roof: WingRoof | null }>();
/** valba s hřebenem `inset` metrů od okapu, kde drobné zuby obrysu nedělají vlastní hřeben; `null` = nic by neušetřila */
function plainHip(rec: HipRec, inset: number): WingRoof | null {
  const known = plainHips.get(rec);
  if (known?.p === rec.p) return known.roof;
  const rings = [rec.p, ...(rec.holes ?? [])], corners = rings.reduce((n, r) => n + r.length / 2, 0);
  let roof = corners > 4 ? wingRoof(rings, inset, keepRoofEaves(rec.id)) : null;
  if (roof) {
    const cap = roof.cap.reduce((n, rs) => n + rs.reduce((m, r) => m + r.length / 2, 0) + 2 * rs.length - 4, 0);
    const tris = [...roof.faces, ...roof.ledges].reduce((n, q) => n + q.tris.length, cap);
    if (Math.abs(roof.depth - inset) > 0.01 || tris >= 3 * corners + 2 * rings.length - 4) roof = null;
  }
  plainHips.set(rec, { p: rec.p, roof });
  return roof;
}

/** půdorys komína, vikýře i okna od středu do stran (m) */
const SEAT = 0.7;
/** Usadí prvky na roviny střechy `roof` se sklonem `slope`; `null` = pod některým není jedna rovina. */
function seatDetails(items: RoofDetail[], roof: WingRoof, eave: number, slope: number): RoofDetail[] | null {
  const out: RoofDetail[] = [];
  for (const q of items) {
    const at = wingPlane(roof, q.x, q.z), g = at ? Math.hypot(at.gx, at.gz) : 0;
    if (!at || g < 0.1) return null;
    for (const [a, b] of [[SEAT, SEAT], [SEAT, -SEAT], [-SEAT, SEAT], [-SEAT, -SEAT]]) {
      const dx = (a * at.gx - b * at.gz) / g, dz = (a * at.gz + b * at.gx) / g, side = wingPlane(roof, q.x + dx, q.z + dz);
      if (!side || Math.abs(side.d - at.d - dx * at.gx - dz * at.gz) * slope > 0.02) return null;
    }
    out.push({ ...q, y: eave + at.d * slope, pitch: Math.atan(slope * g), yaw: Math.atan2(-at.gx, -at.gz) });
  }
  return out;
}

/** vodorovné odsazení hřebene valbové střechy od okapu (m) */
function roofInset(p: ArrayLike<number>, area: number): number {
  return Math.max(1, Math.min(5, (area / perimeter(p)) * 0.9));
}

type P3 = [number, number, number];
/** čtyřúhelník zdi bez oken s normálou (nx, ny, nz) */
function wallQuad(gb: Builder, a: P3, b: P3, c: P3, d: P3, nx: number, ny: number, nz: number, ex: [number, number]): void {
  const [i, j, k, l] = [a, b, c, d].map((q) => gb.vert(q[0], q[1], q[2], nx, ny, nz, ex[0], ex[1], 0));
  facingQuad(gb, i, j, k, l, nx, ny, nz);
}
/** atribut aFac plochy bez oken (shader ji kreslí jen barvou) */
const PLAIN: [number, number] = [0, -1];

/** plocha zdiva Hladové zdi (opukaWall.ts); `a`, `d` jsou na začátku úseku (u0), `b`, `c` na konci (u1) */
function opukaQuad(gb: Builder, a: P3, b: P3, c: P3, d: P3, nx: number, ny: number, nz: number, u0: number, u1: number): void {
  const [i, j, k, l] = [a, b, c, d].map((q, o) => gb.vert(q[0], q[1], q[2], nx, ny, nz, o === 1 || o === 2 ? u1 : u0, -1, OPUKA_WALL));
  facingQuad(gb, i, j, k, l, nx, ny, nz);
}

/**
 * Hradební zeď s korunou podle terénu (world/cityWalls.ts): stěny a koruna po úsecích `step`, v průchodech pěšin otvor
 * s ostěním. `ex` = první dvě složky atributu (u bloků na dálku dlaždice, zblízka „bez oken“).
 */
function addCityWall(gb: Builder, p: ArrayLike<number>, h: number, height: HeightFn, step: number, ex: [number, number], passages: ArrayLike<number>[] = [], opuka = false): void {
  const n = p.length / 2, sg = ringArea(p) > 0 ? 1 : -1;
  const top = (x: number, z: number) => wallTop(height, x, z, h);
  const open = wallOpenings(p, h, height, passages);
  let run = 0; // metry po obvodu, ať kvádry zdiva navazují přes lomy
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ax = p[i * 2], az = p[i * 2 + 1], dx = p[j * 2] - ax, dz = p[j * 2 + 1] - az, len = Math.hypot(dx, dz);
    const from = run; run += len;
    if (len < 0.05) continue;
    const nx = (sg * dz) / len, nz = (-sg * dx) / len;
    const at = (s: number) => [ax + (dx * s) / len, az + (dz * s) / len];
    const ts = edgeParams(len, step).map((t) => t * len);
    const tops = ts.map((s) => { const [x, z] = at(s); return top(x, z); });
    const holes = open.flatMap((o) => o.faces.filter((q) => q.edge === i).map((q) => ({ s0: q.s0, s1: q.s1, y: o.y })));
    for (let k = 0; k + 1 < ts.length; k++) {
      const a = ts[k], b = ts[k + 1];
      const yAt = (s: number) => tops[k] + ((tops[k + 1] - tops[k]) * (s - a)) / (b - a);
      const cuts = [a, b, ...holes.flatMap((q) => [q.s0, q.s1]).filter((s) => s > a && s < b)].sort((x, y) => x - y);
      for (let c = 0; c + 1 < cuts.length; c++) {
        const s0 = cuts[c], s1 = cuts[c + 1];
        if (s1 - s0 < 1e-3) continue;
        const hole = holes.find((q) => (s0 + s1) / 2 > q.s0 && (s0 + s1) / 2 < q.s1);
        const [x0, z0] = at(s0), [x1, z1] = at(s1), y0 = yAt(s0), y1 = yAt(s1);
        const b0 = hole ? Math.min(hole.y, y0) : height(x0, z0) - 3, b1 = hole ? Math.min(hole.y, y1) : height(x1, z1) - 3;
        const a0: P3 = [x0, b0, z0], a1: P3 = [x1, b1, z1], a2: P3 = [x1, y1, z1], a3: P3 = [x0, y0, z0];
        if (opuka) opukaQuad(gb, a0, a1, a2, a3, nx, 0, nz, from + s0, from + s1);
        else wallQuad(gb, a0, a1, a2, a3, nx, 0, nz, ex);
      }
    }
  }
  // ostění a klenák průchodu mezi oběma líci
  const reveal = (a: P3, b: P3, c: P3, d: P3, nx: number, ny: number, nz: number): void => {
    if (opuka) opukaQuad(gb, a, b, c, d, nx, ny, nz, 0, Math.hypot(b[0] - a[0], b[2] - a[2]));
    else wallQuad(gb, a, b, c, d, nx, ny, nz, ex);
  };
  for (const { quad: q, y0, y } of open) {
    const ux = q[2] - q[0], uz = q[3] - q[1], L = Math.hypot(ux, uz) || 1;
    reveal([q[0], y0, q[1]], [q[6], y0, q[7]], [q[6], y, q[7]], [q[0], y, q[1]], ux / L, 0, uz / L);
    reveal([q[2], y0, q[3]], [q[4], y0, q[5]], [q[4], y, q[5]], [q[2], y, q[3]], -ux / L, 0, -uz / L);
    reveal([q[0], y, q[1]], [q[2], y, q[3]], [q[4], y, q[5]], [q[6], y, q[7]], 0, -1, 0);
  }
  const ring = toV2(p);
  for (const t of triangulateBuildingShape(ring, [])) {
    for (const s of splitTriangle(t.flatMap((v) => [ring[v].x, ring[v].y]), step)) {
      const v = [0, 2, 4].map((o) => gb.vert(s[o], top(s[o], s[o + 1]), s[o + 1], 0, 1, 0, opuka ? 0 : ex[0], opuka ? -1 : ex[1], opuka ? OPUKA_WALL : 0));
      const cross = (s[2] - s[0]) * (s[5] - s[1]) - (s[3] - s[1]) * (s[4] - s[0]);
      if (cross > 0) gb.tri(v[0], v[2], v[1]); else gb.tri(v[0], v[1], v[2]);
    }
  }
}

/** cimbuří Hladové zdi na vnější (jihozápadní) straně: stínky 1,8 m s mezerou 1,2 m, 0,9 m nad korunou */
function addMerlons(gb: Builder, p: ArrayLike<number>, h: number, height: HeightFn): void {
  const n = p.length / 2, sg = ringArea(p) > 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ax = p[i * 2], az = p[i * 2 + 1], dx = p[j * 2] - ax, dz = p[j * 2 + 1] - az, len = Math.hypot(dx, dz);
    const ux = dx / len, uz = dz / len, nx = sg * uz, nz = -sg * ux;
    if (len < 3 || -0.6 * nx + 0.8 * nz < 0.1) continue;
    const count = Math.floor(len / 3), gap = len / count;
    for (let k = 0; k < count; k++) {
      const s0 = (k + 0.5) * gap - 0.9, s1 = s0 + 1.8;
      const x0 = ax + ux * s0, z0 = az + uz * s0, x1 = ax + ux * s1, z1 = az + uz * s1, ix = -nx * 0.5, iz = -nz * 0.5;
      const t0 = wallTop(height, x0, z0, h), t1 = wallTop(height, x1, z1, h), y0 = Math.min(t0, t1) - 0.5, y = Math.max(t0, t1) + 0.9;
      opukaQuad(gb, [x0, y0, z0], [x1, y0, z1], [x1, y, z1], [x0, y, z0], nx, 0, nz, s0, s1);
      opukaQuad(gb, [x0 + ix, y0, z0 + iz], [x1 + ix, y0, z1 + iz], [x1 + ix, y, z1 + iz], [x0 + ix, y, z0 + iz], -nx, 0, -nz, s0, s1);
      opukaQuad(gb, [x0, y0, z0], [x0 + ix, y0, z0 + iz], [x0 + ix, y, z0 + iz], [x0, y, z0], -ux, 0, -uz, 0, 0.5);
      opukaQuad(gb, [x1, y0, z1], [x1 + ix, y0, z1 + iz], [x1 + ix, y, z1 + iz], [x1, y, z1], ux, 0, uz, 0, 0.5);
      opukaQuad(gb, [x0, y, z0], [x1, y, z1], [x1 + ix, y, z1 + iz], [x0 + ix, y, z0 + iz], 0, 1, 0, s0, s1);
    }
  }
}

/** Strop a boční stěny jsou součástí dávky domu; tmavší obklad a rozsvícená stropní svítidla. */
function addPassage(gb: Builder, plan: PassagePlan, height: HeightFn, base: number, facade: Color): void {
  const surface = plan.plain ? PLAIN : PASSAGE_PLASTER;
  gb.setColor(tmpG.copy(facade).multiplyScalar(0.61));
  for (const { a, b, ay, by } of plan.walls) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nx = (a[1] - b[1]) / l, nz = (b[0] - a[0]) / l, V = (p: ArrayLike<number>, y: number, top: number) => gb.vert(p[0], y, p[1], nx, 0, nz, ...surface, 0, PASSAGE_DEPTH + Math.max(0, top - y));
    facingQuad(gb, V(a, base, ay), V(b, base, by), V(b, by, by), V(a, ay, ay), nx, 0, nz);
  }
  gb.setColor(tmpG.copy(facade).multiplyScalar(0.45));
  for (const rings of plan.floors) {
    const [outer, ...holes] = rings.map((p) => Array.from({ length: p.length / 2 }, (_, i) => new Vector2(p[i * 2], p[i * 2 + 1])));
    const faces = triangulateBuildingShape(outer, holes);
    const pts = [outer, ...holes].flat();
    const ii = pts.map(({ x, y: z }) => gb.vert(x, height(x, z) + PASSAGE_H, z, 0, -1, 0, ...surface, 0, PASSAGE_DEPTH));
    for (const [a, b, c] of faces) {
      const u = pts[b], v = pts[c], p = pts[a];
      if ((u.x - p.x) * (v.y - p.y) >= (u.y - p.y) * (v.x - p.x)) gb.tri(ii[a], ii[b], ii[c]);
      else gb.tri(ii[a], ii[c], ii[b]);
    }
  }
  gb.setColor(tmpG.set('#9d8567'));
  for (const { x, z, y } of plan.lights) {
    // Vrchol stropu interpoluje DMR; svítidlo má malý odstup od jeho roviny.
    const h = y + PASSAGE_H - 0.18;
    wallQuad(gb, [x - 0.20, h, z - 0.10], [x + 0.20, h, z - 0.10], [x + 0.20, h, z + 0.10], [x - 0.20, h, z + 0.10],
      0, -1, 0, PASSAGE_FIXTURE);
  }
}

export function isCornerProfile(code: number | undefined): boolean {
  return code === CORNER_CODE.seifertova || code === CORNER_CODE.karlin;
}

function emitSurveyedRoof(gb: Builder, kind: 'dome' | 'pediment', eave: number, facade: string, tile?: [number, number]): void {
  addSurveyedRoof(kind, eave, tile !== undefined, (points, surface, code = 0, width = 0, height = 0) => {
    const [a, b, c] = points;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const n = Math.hypot(nx, ny, nz);
    if (n < 1e-6) return;
    gb.setColor(tmpC.set(surface === 'copper' ? '#626a5b' : surface === 'iron' ? '#474d41' : facade)
      .multiplyScalar(surface === 'cornice' ? 0.79 : 1));
    const mark = code ? packProfileRun(width, { code }) : surface === 'copper' ? COVER.copper : 0;
    const h = Math.min(...points.map(p => p[1]));
    const i = gb.v;
    for (const [x, y, z] of points) {
      // Horizontální souřadnice roste od prvního dolního vrcholu plochy.
      const fromA = Math.min(width, Math.hypot(x - a[0], z - a[2]));
      gb.vert(x, y, z, nx / n, ny / n, nz / n, tile?.[0] ?? fromA, tile?.[1] ?? (code ? y - h : -1),
        tile ? 0 : mark, code ? packFacade(height, 0) : 0);
    }
    gb.tri(i, i + 1, i + 2);
    if (points.length === 4) gb.tri(i, i + 2, i + 3);
  });
}

/**
 * Zděné stěny bez pater, říms, štítu a arkýře. Dům se zaměřenou střechou IPR má stěny rozvržené podle ní a zůstává domem,
 * výjimkou jsou jen kostely podle typu. Střecha se do domu vloží až po označení hran, proto se ptá teprve stavba.
 */
function masonryWalls({ rec, iprRoof }: PlacedBuilding, area = Math.abs(ringArea(rec.p))): ReturnType<typeof stoneWalls> {
  return iprRoof && !isChurchBuilding(rec) ? '' : stoneWalls(rec, area);
}

/** Šikmá krytina střechy bez stěn nesmí okap stáhnout pod průchozích 2,3 m. */
const canopyRise = (rec: BuildingRec, roofH: number) => Math.min(roofH, Math.max(0.4, rec.h - 2.3));

/** Okap střechy bez stěn: zaměřený podle IPR, jinak výška z OSM bez šikmé krytiny. */
export const canopyEave = ({ rec, iprRoof, top }: PlacedBuilding): number => iprRoof?.eave ?? top - canopyRise(rec, facadeRoofHeight(rec));

/** Krytina jako u domu, pod okapem místo stěn deska, podhled a sloupky. */
function addCanopy(gb: Builder, info: PlacedBuilding): void {
  const { rec, iprRoof } = info;
  if (info.canopyPosts === null) return;
  const st = buildingStyle(rec), eave = canopyEave(info), mark = COVER[st.covering];
  addOpenCanopy(gb, rec, eave, PLAIN, canopyColumns(rec, eave, info.streetHeight ?? (() => info.base), info.canopyPosts));
  const roofCol = tmpR.set(st.roof), startRoof = gb.v;
  if (iprRoof) {
    addIprRoof(gb, iprRoof, tmpC.set(st.facade), roofCol, mark, ringEdges(rec));
    return;
  }
  gb.setColor(roofCol);
  if (APEX_ROOFS.has(st.roofShape) && !rec.holes?.length) apexRoof(gb, rec.p, eave, info.top, mark);
  else if (eave >= info.top || !hip(gb, rec, st, eave, info.top - eave, mark, false)) {
    roofCapPolygon(gb, rec.p, rec.holes ?? [], eave, st.surface ? FLAT_COVER[st.surface] : mark);
    return;
  }
  gb.roofSnow(startRoof, eave);
}

function ringEdges({ p, holes = [] }: BuildingRec): IprWallEdges {
  const edges = new IprWallEdges();
  for (const r of [p, ...holes]) for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length;
    edges.add(r[i], r[i + 1], r[j], r[j + 1]);
  }
  return edges;
}

// Domy, kde nové dělení celé výšky zdi nesedí na skutečná okna: řady pod původním okapem zůstávají. ID → střed dlaždice.
const KEEP_WINDOWS = new Map<number, string>([
  [30094064, '750,250'], [29169206, '-1250,250'], [390952689, '-250,-250'], [31773694, '250,250'], [73472, '-1250,-250'],
  [3367881, '-1250,-250'], [29112562, '-1250,-250'], [30475796, '-1250,250'], [73209, '750,250'], [86194, '-1750,-250'],
  [559155095, '-2250,-250'], [182783342, '-750,-250'], [30825233, '-250,-250'], [4829537, '750,-250'], [142233, '-2250,-250'],
  [31617395, '-1750,-250'], [524936755, '-1250,-250'], [37086982, '-250,-250'], [179172309, '750,-250'], [70485, '-1250,250'],
  [511476563, '-750,250'], [5643917, '250,250'], [559083015, '750,250'], [42743057, '-1750,-250'], [86180, '-1250,-250'],
  [158483743, '750,-250'], [27909225, '250,750'], [TRZISTE, '-1250,250'], [85310, '250,1250'], [34170014, '250,1250'],
]);

/** římsa z OSM nad střechou IPR podle středu dlaždice */
const keepsCornice = (id: number, midX: number, midZ: number): boolean =>
  keepIprLedge(midX / 500 - 0.5, midZ / 500 - 0.5, id) ||
  (midX === 250 && midZ === 750 && id === VACLAVSKE) ||
  (midX === 250 && midZ === 250 && id === DORFLER) ||
  (midX === -250 && midZ === -250 && josefovCornice(id)) ||
  (midX === -750 && midZ === -250 && id === KLAROV_CORNICE) ||
  (midX === -250 && midZ === 250 && rytirskaCornice(id)) ||
  (midX === -1250 && midZ === 250 && id === TRZISTE_CORNICE);

/** Domy s ručně ověřeným členěním průčelí: vlastní okap po průčelích (frontEaves) se u nich nepoužije, v detailu ani v dálce. */
const OWN_FLOORS = new Set<number>([KOLOWRAT, HERZOG, 173673094, 30325926, 179164010, 29169102, 179172310, 68416, 4265915, 164073,
  27851390, 5912240, 34114710, 31026728, 31777120, 27820693, ...profiledEdges.keys()]);
export function ownEaves(info: PlacedBuilding, midX: number, midZ: number): (number | undefined)[][] | undefined {
  const { rec, iprRoof } = info;
  const surveyed = (iprRoof && templeEaves(rec)) ?? lambEaves(info);
  if (surveyed) return [surveyed];
  if (!iprRoof || iprRoof.wing || OWN_FLOORS.has(rec.id) || modernFacadeProfile(rec.id) || masonryWalls(info) ||
    KEEP_WINDOWS.get(rec.id) === `${midX},${midZ}` || keepsCornice(rec.id, midX, midZ)) return;
  return frontEaves(iprRoof, [rec.p, ...(rec.holes ?? [])]);
}

/** pata stěn a výška střechy nad okapem; stejně je potřebuje stavba domu i hledání splývajících stěn */
function wallHeights(info: PlacedBuilding, st: ReturnType<typeof buildingStyle>, hallRidge: ReturnType<typeof blockRidge>, church: boolean): { yBase: number; roofH: number; turret: boolean } {
  const { rec } = info, raised = (rec.minH ?? 0) > 0;
  let yBase = raised ? info.base + (rec.minH as number) : info.base - 3;
  // Zatímco info.top vychází z maxima terénu, kóty školy a Trčkovského domu jsou vztažené k patě.
  const measured = rec.id === KORUNA ? KORUNA_EAVE : rec.id === TYN_SCHOOL ? SCHOOL_EAVE : rec.id === TRCKA ? TRCKA_EAVE : undefined;
  let roofH = measured === undefined ? facadeRoofHeight(rec, st, hallRidge) : info.top - info.base - measured;
  // sanktusník nebo fiála kostela (sv. Vít `243800050`: trojúhelník 2,4 m² ve 51–80 m): štíhlá věžička se stěnami
  // v barvě krytiny a jehlanem přes půl výšky místo bledého hranolu s nízkou stříškou
  const turret = church && APEX_ROOFS.has(st.roofShape) && !rec.holes?.length && (rec.minH ?? 0) > 0 && st.area < TURRET_MAX_AREA;
  if (turret) roofH = (info.top - yBase) * 0.5;
  if ((rec.minH ?? 0) > 0) roofH = raisedRoofHeight(rec, st.roofShape, roofH, info.top - yBase);
  yBase = info.seat ?? yBase;
  if (roofH > 0 && isSpire(rec, st.roofShape)) roofH = info.top - yBase;
  return { yBase, roofH, turret };
}

/** členění po patrech mají ručně ověřené domy vlastní a jejich stěny se neřežou */
const FIXED_WALLS = new Set<number>([KOLOWRAT, HERZOG, 173673094, 30325926, 179164010, 29169102, 179172310, 68416, 4265915, 164073,
  27851390, 5912240, 34114710, 31026728, 31777120, 27820693]);

/** podklad pro coplanarWalls: jen domy se stěnami, které staví addBuilding */
function wallItem(info: PlacedBuilding, midX: number, midZ: number): WallItem | null {
  const { rec, iprRoof } = info;
  if ((rec.t === 'balcony' && info.balconies?.length) || isCastle(rec.id) || isOpenCanopy(rec) || info.wall || info.oriel || isPortal(rec.id)) return null;
  const st = buildingStyle(rec), church = masonryWalls(info, st.area) !== '';
  const { yBase, roofH, turret } = wallHeights(info, st, st.hallRise ? blockRidge(rec.p, 0, ringArea(rec.p) > 0) : null, church);
  if (turret) return null;
  const fixed = !!iprRoof && (FIXED_WALLS.has(rec.id) || profiledEdges.has(rec.id) || keepsCornice(rec.id, midX, midZ) || KEEP_WINDOWS.get(rec.id) === `${midX},${midZ}`);
  const measured = !iprRoof ? colloredoRoof(rec.id) : undefined;
  const own = ownEaves(info, midX, midZ), eave = iprRoof?.eave ?? measured?.eave ?? (templeFront(rec) ? fallbackEave(info, roofH) : info.top - roofH);
  const arcades = new Set(info.arcades?.map((a) => a.edge));
  let top = measured?.ridge ?? info.top;
  if (iprRoof) for (const face of iprRoof.near) for (const q of face) top = Math.max(top, q[1]);
  return {
    id: rec.id, p: rec.p, holes: rec.holes, bottom: yBase, ground: !rec.minH && info.seat === undefined, top,
    solid: !rec.holes?.length && !info.passage && !info.arcades?.length,
    shop: (i) => !!info.shopEdges?.has(i),
    eave: (ring, i) => fixed || info.passage?.opens[ring][i] || (!ring && (arcades.has(i) || iprRoof?.internalEdge === i)) ? undefined : own?.[ring][i] ?? eave,
  };
}

function wallPlan(list: readonly PlacedBuilding[], midX: number, midZ: number): { hidden: Set<PlacedBuilding>; cuts: Map<PlacedBuilding, Map<string, WallCut[]>>; plan: WallPlan; items: WallItem[] } {
  const used: PlacedBuilding[] = [], items: WallItem[] = [];
  for (const info of list) { const it = wallItem(info, midX, midZ); if (it) { used.push(info); items.push(it); } }
  const plan = coplanarWalls(items);
  return { hidden: new Set([...plan.hidden].map((k) => used[k])), cuts: new Map([...plan.cuts].map(([k, c]) => [used[k], c])), plan, items };
}
/** jen pro testy a měření: co by se v dlaždici vynechalo */
export const tileWallPlan = (list: readonly PlacedBuilding[], midX: number, midZ: number): ReturnType<typeof wallPlan> => wallPlan(list, midX, midZ);

// Oba díly od measuredWing sdílejí původní obrys i přesné souřadnice konců řezu.
function lowerWing(info: PlacedBuilding, list: readonly PlacedBuilding[]): PlacedBuilding | undefined {
  const { whole, id } = info.rec;
  return whole && hasMeasuredWing(id) ? list.find(b => b.rec.id === id && b.rec.whole === whole && b.top < info.top) : undefined;
}

function reverseEdge(p: ArrayLike<number>, ax: number, az: number, bx: number, bz: number): boolean {
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    if (p[j] === bx && p[j + 1] === bz && p[i] === ax && p[i + 1] === az) return true;
  }
  return false;
}

// Za krátkým ústupkem může průčelí pokračovat podél řezu. Při šikmém
// pohledu pak nižší střecha zakryje parapety na odsazené části.
function recessedWingWall(p: ArrayLike<number>, low: ArrayLike<number>, i: number, nx: number, nz: number, outward: boolean): boolean {
  const n = p.length / 2;
  for (const dir of [-1, 1]) {
    const j = (i + 2 * dir + n) % n, k = (j + 1) % n;
    const a = 2 * (dir === 1 ? (i + 1) % n : i), b = 2 * (dir === 1 ? j : k);
    const dx = p[b] - p[a], dz = p[b + 1] - p[a + 1];
    // Nejvýše jedna buňka rastru. Vyčnívající část před střechou necháme být.
    if (Math.hypot(dx, dz) > 1 || dx * nx + dz * nz <= 0) continue;
    const x = p[2 * k] - p[2 * j], z = p[2 * k + 1] - p[2 * j + 1];
    // Stejný směr obou hran a odchylka nejvýše 10 cm na metr.
    if ((z * nx - x * nz > 0) !== outward || Math.abs(x * nx + z * nz) > 0.1 * Math.hypot(x, z)) continue;
    if (reverseEdge(low, p[2 * j], p[2 * j + 1], p[2 * k], p[2 * k + 1])) return true;
  }
  return false;
}

function addBuilding(gb: Builder, info: PlacedBuilding, keepLowerFloors = false, reduceEaves = false, profiles = false,
  eaves?: (number | undefined)[][], cuts?: ReadonlyMap<string, WallCut[]>, lower?: PlacedBuilding): void {
  const measured = !info.iprRoof ? colloredoRoof(info.rec.id) : undefined;
  // Zaměřená koruna patří renderu. Známé průchody i pochozí síť
  // si berou původní PlacedBuilding, jehož půdorys a výšku neměníme.
  if (measured) info = { ...info, top: measured.ridge, rec: { ...info.rec, fixedTop: true } };
  const { rec } = info;
  if (rec.id === MORZIN) return morzinPalace(gb, undefined, gb.party);
  if (isVinohradyTheatre(rec.id)) return vinohradyTheatre(gb, rec.id);
  if (isFlorencMuseum(rec.id)) return florencMuseum(gb, rec.id);
  if (isAntonin(rec.id)) return antonin(gb, rec.id, info.base);
  if (tollhousePart(rec.id)) return drawTollhouse(gb, rec.id, undefined, gb.far ? 'body' : 'all');
  if (rec.id === BURGRAVE) return burgrave(gb, rec.p, info.base);
  if (isPetrinChurch(rec.id)) return petrinChurch(gb, rec.id, info.base);
  if (strakaDome(rec)) return strakaRoof(gb, rec, info.base, info.top);
  if (rec.id === STRAKA && rec.p.length > 20) strakaChimneys(gb, info.top);
  if (rec.id === LETNA_CHATEAU) return letnaChateau(gb, info.base);
  if (rec.id === BURGRAVE_WALL) return burgraveWall(gb, rec.p, info.base, info.top);
  if (rec.id === PRACHARNA) return pracharna(gb, info.base);
  if (rec.t === 'balcony' && info.balconies?.length) return;
  if (isCastle(rec.id)) return addCastle(gb, rec, undefined, false, info.streetHeight);
  if (isPortal(rec.id)) {
    const portal = PORTALS.get(rec.id)?.add;
    portal?.(gb, info.base, 'body');
    if (portal && gb.far) { const v0 = gb.v; portal(gb, info.base, 'far'); gb.far.push({ ...portalAt(info), v0, v1: gb.v }); }
    return;
  }
  if (isOpenCanopy(rec)) return addCanopy(gb, info);
  const st = buildingStyle(rec);
  if (info.wall) {
    gb.setColor(tmpC.set(st.facade));
    addCityWall(gb, rec.p, rec.h, info.wall.height, WALL_STEP, PLAIN, info.wall.passages, rec.name === CRENELLATED);
    return;
  }
  const plaster = info.host && !rec.c ? buildingStyle(info.host.rec).facade : st.facade;
  if (info.oriel && info.host) {
    addOrielPart(gb, info, {
      facade: tmpC.set(plaster), trim: tmpG.set(plaster).lerp(WHITE, 0.35), roof: tmpR.set(st.roof), mark: COVER[st.covering],
      eave: info.host.iprRoof?.eave ?? info.host.top - facadeRoofHeight(info.host.rec), dome: st.roofShape === 'onion' || st.roofShape === 'dome',
    });
    return;
  }
  const facade = rec.id === TUSCAN ? tuscanPlaster : rec.id === KORUNA ? korunaStone : rec.id === TYN_SCHOOL ? schoolPlaster : rec.id === TRCKA ? trckaPlaster : tmpC.set(plaster);
  const roofShape = st.roofShape;
  const roofCol = tmpR.set(st.roof);
  const area = st.area;
  const hallRidge = st.hallRise ? blockRidge(rec.p, 0, ringArea(rec.p) > 0) : null;
  const apex = APEX_ROOFS.has(roofShape) && !rec.holes?.length;
  const walls = masonryWalls(info, area), church = walls !== '';
  const baroque = walls === 'tower' ? TOWER_FLAG : church && isBaroqueChurch(rec) ? BAROQUE_FLAG : 0;
  const { yBase, roofH: fallbackRoofH, turret } = wallHeights(info, st, hallRidge, church);
  const roofH = measured ? measured.ridge - measured.eave : fallbackRoofH;
  info.flatTop = !info.iprRoof && roofH === 0;
  const defaultEave = info.iprRoof?.eave ?? fallbackEave(info, roofH);
  const documentedRows = rec.fixedTop && !info.iprRoof ? CENTRE_FACADE_ROWS.get(rec.id) ?? rec.facadeRows : undefined;
  const streetSill = streetRise(info.top - rec.h - info.base) + UPPER_START;
  const kounickyGround = rec.id === KOUNICKY && rec.p.length === 40 && !info.iprRoof
    ? info.streetHeight?.((rec.p[24] + rec.p[26]) / 2, (rec.p[25] + rec.p[27]) / 2) ?? info.base + 1.3 : undefined;
  const kounicky = kounickyGround !== undefined && defaultEave - kounickyGround > 9;
  // U domů s trvalou římsou a na svahu u sv. Prokopa se původní okap stane hranicí pater.
  // Pod ní ponecháme původní rozteč oken.
  // D95. První řada a parter zůstávají na místě. Od začátku
  // posledního patra jeho celou texturu promítneme do zbývající výšky.
  const rings: ArrayLike<number>[] = [rec.p, ...(rec.holes ?? [])];
  // D115. U 30325926 je doloženo přízemí a jedno patro, u 179164010
  // a 173673094 je počet odhadem. Všechna tři průčelí jsou bez výloh a arkýřů.
  const recalculate = rec.id === 173673094 || rec.id === 30325926 || rec.id === 179164010;
  const cornices = info.iprRoof && profiledEdges.get(rec.id);
  const local = info.iprRoof && (cornices || recalculate || rec.id === 29169102 || rec.id === 179172310 || rec.id === 68416 || rec.id === 4265915 || rec.id === 164073 || rec.id === 27851390)
    ? facadeLevels(info.iprRoof, rings, info.base, info.top - roofH, info.streetHeight, recalculate, cornices, rec.id) : undefined;
  if (cornices) {
    info.corniceBacks = local?.backs;
    info.corniceSoffits = local?.soffits;
  }
  const lowerEave = info.iprRoof && (local || rec.id === 5912240 || rec.id === KAMENNY_BERANEK || rec.id === 31026728);
  const floorDatum = info.iprRoof && (lowerEave || rec.id === KOLOWRAT || rec.id === HERZOG || keepLowerFloors) ? info.top - roofH : defaultEave;
  let upperFronts: UpperFront[] | undefined;
  const raisedWalls: { a: [number, number]; b: [number, number]; top: number }[] = [];
  // D151. Pět podlaží podle OSM. Římsa půlí čtyři řady nad parterem.
  // U křídla ponecháme původní členění po celé délce dotčených stěn.
  const rows = rec.id === 27820693 ? 1 : 2;
  const crown = info.iprRoof?.wing && (rec.id === 31777120 || rec.id === 27820693)
    ? wingFronts(info.iprRoof, rec.p, floorDatum, rows) : undefined;
  const datum = lowerEave ? snapFacade(floorDatum - info.base) : 0;
  const lastFloor = lowerEave ? datum - (datum - FLOOR_H) / floorCount(datum) : 0;
  const edges = info.iprRoof && new IprWallEdges(profiles);
  const style = cladStyle(rec, st.kind, roofShape, area);
  const outerProfile = church ? undefined : modernFacadeProfile(rec.id);
  const glassDome = outerProfile?.code === GLASS_DOME_FACADE.code, vent = glassDome || outerProfile?.code === STATION_VENT_FACADE.code;
  const keepShops = !!districtBandProfile(rec.id);
  const scopedProfile = isCornerProfile(outerProfile?.code);
  const cornerRoof = scopedProfile ? surveyedCornerRoof(outerProfile?.code, rec.p, false) : undefined;
  if (info.arcades?.length) fitBuildingArcades(info);
  const arc = info.arcades && !church && !turret ? arcadeOpenings(rec.p, info.arcades) : null;
  // Nízký plášť nebo okap IPR pod parterem nemá kreslené otvory.
  const plain = (eave = info.iprRoof?.eave) => !church && (lowFacadeShell(rec) || eave !== undefined && iprPlainFacade(eave, info.base));
  // stěny; kostel: aFac.z = −výška okapu nad terénem (lomená okna v shaderu místo pater), krátké stěny bez oken
  gb.setColor(turret ? roofCol : facade);
  const colloredo = rec.id === COLLOREDO && rec.p.length === 38 || rec.id === COLLOREDO_PASSAGE && rec.p.length === 16;
  const passagePier = rec.id === COLLOREDO_PIER && rec.p.length === 16;
  const buildingFacade = facade;
  let palacePane = 0;
  let rearShops: ReturnType<typeof shopFrontsForRing>['backs'] | undefined;
  for (let ri = 0; ri < rings.length; ri++) {
    const r = rings[ri];
    const n = r.length / 2;
    const ccw = ringArea(r) > 0;
    const outward = ri === 0 ? ccw : !ccw; // díry mají normály dovnitř dvora
    // okna se rozpočítají na průčelí (úsek hran bez rohu), ne na obvod domu: žádné okno nepřeteče přes nároží
    const runs = church || vent ? null : wallRuns(r);
    const facadeCuts = runs && info.passage && info.streetHeight
      ? passageFacadeCuts(r, info.passage.opens[ri], runs.start, info.streetHeight, info.base)
      : undefined;
    const ventLength = vent ? perimeter(r) : 0;
    const fronts = ri === 0 && runs ? roofWingFronts(rec, runs) ?? (info.shopPoints
      ? shopFrontsForRing(r, runs, info.shopPoints, arc ? info.arcades! : [], info.coveredPassages ?? [], info.shopFullRuns, info.passage?.opens[0]) : undefined) : undefined;
    if (fronts?.backs.size) rearShops = fronts.backs;
    const joints = ri === 0 && runs && !church && !rec.minH && info.streetHeight
      ? jointRises(r, runs, (i) => info.streetHeight!(r[i * 2], r[i * 2 + 1]) - info.base, (i) => (eaves?.[0][i] ?? floorDatum) - info.base) : undefined;
    const templeStreet = !ri && rec.id === V_TEMPLU && eaves?.[0][13] !== undefined;
    const lambStreet = !ri && rec.id === KAMENNY_BERANEK && eaves?.[0][18] !== undefined;
    const streetKnots = templeStreet ? [13, 14, 15] : lambStreet ? [...lambFront, 6] : undefined;
    const frontFoot = streetKnots && info.streetHeight
      ? PARTER_H + Math.max(...streetKnots.map(i => joints?.get(i) ?? streetRise(info.streetHeight!(r[2 * i], r[2 * i + 1]) - info.base)))
      : undefined;
    let u = 0;
    for (let i = 0; i < n; i++) {
      const ax = r[i * 2], az = r[i * 2 + 1];
      const bx = r[((i + 1) % n) * 2], bz = r[((i + 1) % n) * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      // Pod překladem průjezdu se obnoví barva stejného líce.
      const facade = (colloredo || passagePier) && !ri && colloredoStreetEdge(rec.id, rec.p, i) ? colloredoPlaster : buildingFacade;
      if (colloredo || passagePier) gb.setColor(facade);
      // normála: pro CCW ring v (x,z) je vnějšek vpravo → (dz, -dx)
      let nx = (bz - az) / len, nz = -(bx - ax) / len;
      if (!outward) { nx = -nx; nz = -nz; }
      if (!ri && info.iprRoof?.internalEdge === i) { u += len; continue; }
      const level = local?.walls[ri][i];
      const own = eaves?.[ri][i];
      // Pod oběma vlastními průčelími zachováme původní výlohy, portály i podloubí.
      const trcka = rec.id === TRCKA && !ri && (i === 11 || i === 13);
      const eave = trcka ? info.base + ARCADE_H : level?.top ?? crown?.walls.get(i) ?? own ?? defaultEave;
      if (!ri && rec.whole && splitWingEdge(rec.id, ax, az, bx, bz)) {
        // Nízká plochá střecha dosedá k plné zdi. Pod ní obě hmoty sdílejí vnitřek.
        if (lower && eave > lower.top) {
          wallQuad(gb, [ax, lower.top, az], [bx, lower.top, bz], [bx, eave, bz], [ax, eave, az], nx, 0, nz, PLAIN);
        }
        u += len;
        continue;
      }
      if (!ri && lower && reverseEdge(lower.rec.p, ax, az, bx, bz)) {
        // Na společné hraně začínají patra až nad nižší střechou, bez druhého přízemí.
        // Pod hřebenem šikmé střechy musí zůstat plná zeď až k jejímu okapu.
        const bottom = lower.iprRoof?.eave ?? lower.top - facadeRoofHeight(lower.rec);
        const cap = Math.min(eave, lower.top);
        if (bottom < cap) wallQuad(gb, [ax, bottom, az], [bx, bottom, bz], [bx, cap, bz], [ax, cap, az], nx, 0, nz, PLAIN);
        const height = eave - lower.top;
        if (height > 0) {
          const width = height >= 2.6 && len >= MIN_WINDOW_WALL ? snapFacade(len) : 0;
          const pack = packFacade(UPPER_START + height, wallRunStyle(style, len, false, false));
          const at = (x: number, z: number, u: number, v: number) =>
            gb.vert(x, lower.top + v, z, nx, 0, nz, u, UPPER_START + v, width, pack);
          facingQuad(gb, at(ax, az, 0, 0), at(bx, bz, len, 0), at(bx, bz, len, height), at(ax, az, 0, height), nx, 0, nz);
        }
        u += len;
        continue;
      }
      if (own !== undefined) raisedWalls.push({ a: [ax, az], b: [bx, bz], top: own });
      const split = level?.split ?? lastFloor;
      const groundV = info.base - yBase; // v=0 na úrovni nejnižšího terénu
      const shop = ri === 0 && info.shopEdges?.has(i);
      const surveyed = scopedProfile ? surveyedCornerCode(outerProfile!.code, ri === 0, ax, az, bx, bz) : 0;
      const runLen = vent ? ventLength : surveyed ? len : runs ? runs.len[i] : len, u0 = surveyed ? 0 : runs ? runs.start[i] : walls === 'tower' ? TOWER_PITCH * (0.5 + Math.ceil(len / TOWER_PITCH / 2)) - len / 2 : u;
      const terminalFront = nx < -0.75 && nz < -0.15 && runLen > 16;
      const wallProfile = rec.id !== TERMINAL_HALL_ID || terminalFront ? outerProfile : undefined;
      const profile = surveyed ? { code: surveyed } : ri === 0 && !scopedProfile && !(shop && keepShops)
        ? wallProfile ?? (traditionalHall(rec, area, roofShape) ? { code: MARKET_HALL_PROFILE_CODE } : undefined)
        : undefined;
      let w = profile ? packProfileRun(runLen, profile) : runLen >= (ri === 0 && !rec.minH ? MIN_PORTAL_WALL : MIN_WINDOW_WALL) ? snapFacade(runLen) : 0, v0 = -groundV + 0.001, v1 = eave - info.base;
      const temple = templeStreet && own !== undefined ? templeAxes[i - 13] : undefined;
      const lamb = lambStreet && own !== undefined;
      const historical = ri === 0 && surveyedFacade(rec.id, ax, az, bx, bz);
      const datumY = trcka ? info.top - facadeRoofHeight(rec, st, hallRidge) : temple || lamb ? floorDatum : own ?? floorDatum;
      const runStyle = wallRunStyle(style, runLen, ri !== 0, i === info.orielEdge);
      const pack = church ? 0 : packFacade(datumY - info.base, runStyle);
      if (!profile && w > 0) w = (ri === 0 ? saskaStairFront(rec.id, i, runLen) : undefined) ?? fronts?.walls.get(i) ?? w;
      if (plain(own)) w = 0;
      if (info.iprRoof && info.streetFront && !ri && !church && !profile && !historical && !rec.minH && style <= 3 &&
          w > 0 && len >= 5 && i !== info.iprRoof.internalEdge && info.freeEdges?.has(i)) {
        const check = info.streetFront;
        (upperFronts ??= []).push({ ax, az, bx, bz, nx, nz, eave, style, street: () => check(i) });
      }
      if (church) {
        w = -(Math.max(0.01, v1) + baroque + (len < CHURCH_MIN_WALL ? CHURCH_SOLID_WALL_FLAG : 0));
        if (turret) v0 = v1 = -1;
      }
      // podloubí: v otevřených úsecích hrany začíná stěna až nad přízemím (okna pater navazují)
      const portal = info.passage?.opens[ri][i];
      const open = ri === 0 ? arc?.spans.get(i) : undefined;
      if (edges) {
        edges.add(ax, az, bx, bz);
        if (portal || open) edges.keepDirection(nx, nz);
      }
      const wiehl = rec.id === WIEHL && !ri && (i === 0 || i === 2 || i === 3);
      const smetana = rec.id === SMETANA && !ri;
      if (!ri && squareEdge(rec.id, i)) {
        wallQuad(gb, [ax,yBase,az], [bx,yBase,bz], [bx,eave,bz], [ax,eave,az], nx, 0, nz, PASSAGE_PLASTER);
        u += len;
        continue;
      }
      if (rec.id === LAZANSKY && !ri && len > 5 && (nx < -0.9 || nz > 0.9)) {
        palacePane = palaceFront(gb, palacePane, info.base, yBase, eave, facade, outward ? [bx, bz] : [ax, az], outward ? [ax, az] : [bx, bz], info.streetHeight);
        gb.setColor(facade);
        u += len;
        continue;
      }
      const wallStart = gb.v, wallFaces = gb.i;
      const pieces: [number, number, boolean, number?][] = [];
      const cut = wiehl || smetana || portal || open ? undefined : cuts?.get(cutKey(ri, i));
      if (historical && !cut && !portal && !open) {
        const street = info.streetHeight;
        const datum = historical.datumAt ?? [(ax + bx) / 2, (az + bz) / 2] as const;
        const ground = street?.(...datum) ?? info.base;
        addSurveyedFacade(gb, historical, outward ? [bx, bz] : [ax, az], outward ? [ax, az] : [bx, bz],
          yBase, eave, ground, street, historical.datumAt ? defaultEave : eave, info.iprRoof);
        gb.setColor(facade);
        u += len;
        continue;
      }
      if (cut) for (const { s0, s1, from } of splitWall(len, cut, eave)) pieces.push([s0, s1, false, from]);
      else if (portal) pieces.push(...wallPieces(len, portal));
      else if (open) {
        let s0 = 0;
        for (const [o0, o1] of open) { if (o0 > s0) pieces.push([s0, o0, false]); pieces.push([Math.max(o0, s0), o1, true]); s0 = Math.max(s0, o1); }
        if (s0 < len) pieces.push([s0, len, false]);
        const spanLift = info.arcades?.find((a) => a.edge === i);
        if (spanLift && info.streetHeight && arcadeSink(rec.p, spanLift, info.base, info.streetHeight) > ARCADE_SINK) {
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
      const flooded = !wiehl && !smetana && info.waterAt && info.streetHeight && ri === 0 && !church && !rec.minH && w > 0 ? floodCells({
        from: u0, to: u0 + len, run: runLen, shop: !!shop, solid: !!profile || style > PAINTED_STYLE, base: info.base, nx, nz,
        point: (s) => [ax + (bx - ax) * (s - u0) / len, az + (bz - az) * (s - u0) / len], ground: info.streetHeight, water: info.waterAt, bed: info.bedAt }) : [];
      // Jen běžný venkovní líc se soklem. Dvory, průjezdy, podloubí, vodní zdivo
      // a fasády s vlastním profilem mají svůj povrch i v části pod patou domu.
      const pavlova = rec.id === 34119273 && v1 > 18;
      const plinth = gb.facadePlinth && !ri && !info.passage && !arc && !cut && !profile && !historical && !outerProfile &&
        !flooded.length && !temple && !lamb && !pavlova && !marketFront(rec) &&
        w >= 0.6 && (runStyle <= 3 || runStyle === PANEL_STYLE);
      const facadeRange = gb.passageRun(facadeCuts?.(i));
      for (const [s0, s1, raised, from] of pieces) {
        gb.passageLimits = facadeRange;
        if (s1 - s0 < 1e-3) continue;
        const f0 = s0 / len, f1 = s1 / len;
        const x0 = ax + (bx - ax) * f0, z0 = az + (bz - az) * f0, x1 = ax + (bx - ax) * f1, z1 = az + (bz - az) * f1;
        const passage = raised && portal && info.streetHeight;
        const span = info.arcades?.find((a) => a.edge === i) ?? { edge: i, t0: 0, t1: len, depth: 0 };
        const arcadeFloor = raised && !portal ? arcadeFloorAt(rec.p, span, (s0 + s1) / 2 - span.t0, info.base, info.streetHeight) : info.base;
        let h0 = passage ? passage(x0, z0) + PASSAGE_H : raised ? arcadeFloor + ARCADE_H : from ?? yBase;
        let h1 = passage ? passage(x1, z1) + PASSAGE_H : h0;
        if (h0 >= eave || h1 >= eave) continue;
        // Kamenné nadpraží a ostění: rám nezužuje skutečný otvor.
        if (passage && !info.passage?.plain) {
          const V = (x: number, y: number, z: number): P3 => [x + nx * 0.025, y, z + nz * 0.025];
          gb.setColor(tmpG.copy(facade).multiplyScalar(0.76));
          wallQuad(gb, V(x0, h0, z0), V(x1, h1, z1), V(x1, h1 + 0.24, z1), V(x0, h0 + 0.24, z0), nx, 0, nz, PASSAGE_PLASTER);
          const trim = (x: number, z: number, y: number, d: number) => wallQuad(gb, V(x, y - PASSAGE_H - 0.12, z),
            V(x + (bx - ax) / len * d, y - PASSAGE_H - 0.12, z + (bz - az) / len * d),
            V(x + (bx - ax) / len * d, y + 0.24, z + (bz - az) / len * d), V(x, y + 0.24, z), nx, 0, nz, PASSAGE_PLASTER);
          if (s0 > 0.16) trim(x0, z0, h0, -0.16);
          if (s1 < len - 0.16) trim(x1, z1, h1, 0.16);
          gb.setColor(facade);
        }
        if (wiehl) {
          wallQuad(gb, [x0,h0,z0], [x1,h1,z1], [x1,eave,z1], [x0,eave,z0], nx, 0, nz, PASSAGE_PLASTER);
          continue;
        }
        if (trcka && h0 >= eave && h1 >= eave) continue;
        if (rec.id === TYN_SCHOOL && !ri && i < 2) {
          // Stejná omítka a výška pro útlum lamp jako na pilířích podloubí.
          const at = (x: number, y: number, z: number) =>
            gb.vert(x, y, z, nx, 0, nz, x*nz-z*nx, y-info.base, ARCADE_WALL, SCHOOL_PLASTER_PACK);
          facingQuad(gb, at(x0,h0,z0), at(x1,h1,z1), at(x1,eave,z1), at(x0,eave,z0), nx, 0, nz);
          continue;
        }
        let w0 = raised || from !== undefined ? h0 - info.base : v0, w1 = raised || from !== undefined ? h1 - info.base : v0;
        const spanLift = info.arcades?.find((a) => a.edge === i);
        const lifted = !!arc && !!open && !!info.streetHeight && !!spanLift && arcadeSink(rec.p, spanLift, info.base, info.streetHeight) > ARCADE_SINK;
        const street = ri === 0 && !church && !rec.minH && (!arc || (lifted && !raised)) && w > 0 ? info.streetHeight : undefined;
        // u rozdělené stěny leží chodník na spojnici rohů jako v celém kuse, okna přízemí se nepohnou
        const y0 = joints?.get(i), y1 = joints?.get((i + 1) % n), foot = (x: number, z: number, y?: number): number => y === undefined ? street!(x, z) : info.base + y;
        const walk = (f: number, x: number, z: number): number => cut ? foot(ax, az, y0) * (1 - f) + foot(bx, bz, y1) * f : foot(x, z, f < 1e-6 ? y0 : f > 1 - 1e-6 ? y1 : undefined);
        const extendPlinth = plinth && street && w0 < 0 && w1 < 0;
        const packAt = (code: number, rise: number) => {
          const value = packStreet(code, rise);
          return extendPlinth ? withFacadePlinth(value) : value;
        };
        const pack0 = street ? packAt(pack, walk(f0, x0, z0) - info.base) : pack;
        const pack1 = street ? packAt(pack, walk(f1, x1, z1) - info.base) : pack;
        if (kounicky && !ri && kounickyFrontEdge(i)) {
          gb.setColor(kounickyPlaster);
          wallQuad(gb, [x0, h0, z0], [x1, h1, z1], [x1, eave, z1], [x0, eave, z0], nx, 0, nz, PASSAGE_PLASTER);
          gb.setColor(facade);
          continue;
        }
        const windowCuts: { a: number; b: number; cut: number; omit: boolean; rowTop: number }[] = [];
        if (lifted && w > 0 && !portal && spanLift) {
          const shaderEave = pack > 0 ? pack - STYLE_FLAG * Math.floor(pack / STYLE_FLAG) : v1;
          const count = bayCount(runLen), bay = snapFacade(runLen) / count;
          for (let axis = 0; axis < count; axis++) {
            const cu = u0 + (axis + 0.5) * bay;
            const a = Math.max(0, cu - u0 - ARCADE_WINDOW_HALF), b = Math.min(len, cu - u0 + ARCADE_WINDOW_HALF);
            if (b < spanLift.t0 || a > spanLift.t1 || b - a < 0.2) continue;
            const cut = arcadeWindowCut(rec.p, spanLift, info.base, info.streetHeight, a, b);
            const win = arcadeWindowLeft(cut - info.base, shaderEave);
            // Při vynechání okna zakryj i přesahy štukového nástavce.
            const omit = win.left < 0.9;
            // Vedle oblouku drž původní řez soklu. Posun o 14 cm může změnit
            // zaokrouhlení výšky chodníku o čtvrt metru a odhalit základové zdivo.
            const half = omit && raised ? Math.max(ARCADE_WINDOW_HALF, windowHeadProfile(Math.floor(pack / STYLE_FLAG))?.halfWidth ?? 0) : ARCADE_WINDOW_HALF;
            windowCuts.push({ a: Math.max(0, cu - u0 - half), b: Math.min(len, cu - u0 + half), cut, omit, rowTop: win.rowTop });
          }
        }
        if ((marketFront(rec) || pavlova) && w && !ri && !raised && from === undefined) {
          const row = (lo: number, hi: number, start: number, end: number, width: number, code: number) => {
            const bottom = info.base + lo * v1, top = info.base + hi * v1;
            facingQuad(gb,
              gb.vert(x0, lo ? bottom : h0, z0, nx, 0, nz, u0 + s0, lo ? start : w0, width, lo ? code : pack0),
              gb.vert(x1, lo ? bottom : h1, z1, nx, 0, nz, u0 + s1, lo ? start : w1, width, lo ? code : pack1),
              gb.vert(x1, top, z1, nx, 0, nz, u0 + s1, end, width, lo ? code : pack1),
              gb.vert(x0, top, z0, nx, 0, nz, u0 + s0, end, width, lo ? code : pack0), nx, 0, nz);
          };
          const width = snapFacade(runLen);
          row(0, 0.22, 0, PARTER_H, w, pack);
          // Čp. 1787 má nad bosovaným parterem tři tmavší patra a světlé poslední patro.
          if (pavlova) {
            gb.setColor(pavlovaPlaster);
            row(0.22, 0.82, UPPER_START, 4 * FLOOR_H, width, packFacade(4 * FLOOR_H, 1));
            gb.setColor(facade);
            row(0.82, 1, UPPER_START, 2 * FLOOR_H, width, packFacade(2 * FLOOR_H, 1));
            continue;
          }
          // Tržnice má nad přízemím velké oblouky bez vrat (docs/VYSKY-IPR.md).
          row(0.22, 0.49, 6, 12, packProfileRun(runLen, { code: MARKET_HALL_PROFILE_CODE }), packFacade(12, 0));
          row(0.49, 0.87, UPPER_START, 3 * FLOOR_H, width, packFacade(3 * FLOOR_H, 1));
          row(0.87, 1, UPPER_START, 2 * FLOOR_H, width, packFacade(2 * FLOOR_H, 2));
          continue;
        }
        // Jediné rovné průčelí bez zvláštního členění. Podél svahu kopíruje
        // chodník jen parter, horní pás má vodorovný počátek a končí v okapu IPR.
        // Jen vývojová sonda. Z geometrie střechy nelze určit počet skutečných
        // oken ani podlaží (viz docs/IPR-PETRIN-PRUCELI.md).
        const rise = import.meta.env.DEV && import.meta.env.MODE === 'ipr-facade' &&
          info.iprRoof && street && !profile && !style && !portal && !shop && runLen === len
          ? iprFacadeRise(runLen, info.top - roofH - info.base, v1, pack0, pack1) : 0;
        if (rise) {
          const cut = FACADE_CUT + rise, y = info.base + cut;
          const upper = packFacade(v1 - rise, 0);
          facingQuad(gb,
            gb.vert(x0, h0, z0, nx, 0, nz, 0, w0, w, pack0),
            gb.vert(x1, h1, z1, nx, 0, nz, len, w1, w, pack1),
            gb.vert(x1, y, z1, nx, 0, nz, len, cut, w, pack1),
            gb.vert(x0, y, z0, nx, 0, nz, 0, cut, w, pack0), nx, 0, nz);
          facingQuad(gb,
            gb.vert(x0, y, z0, nx, 0, nz, 0, FACADE_CUT, w, upper),
            gb.vert(x1, y, z1, nx, 0, nz, len, FACADE_CUT, w, upper),
            gb.vert(x1, eave, z1, nx, 0, nz, len, v1 - rise, w, upper),
            gb.vert(x0, eave, z0, nx, 0, nz, 0, v1 - rise, w, upper), nx, 0, nz);
          continue;
        }
        const storey = !ri && !raised && from === undefined ? TALL_STOREYS.get(rec.id) : undefined;
        if (storey) {
          // Patra se počítají od okapu, řady jsou proto vodorovné i ve svahu a na nižší straně jich je víc.
          const height = Math.round((eave - info.base) / storey) * FLOOR_H, scale = FLOOR_H / storey;
          const v = (y: number) => height - (eave - y) * scale;
          const code = packFacade(height, wallRunStyle(style, runLen, false, false));
          const ground = info.streetHeight ? (info.streetHeight(ax, az) + info.streetHeight(bx, bz)) / 2 : info.base;
          const split = eave - (height - PARTER_H) / scale, buried = ground - (eave - height / scale) > BURIED_PARTER;
          const band = (from: number, to: number, lo0: number, lo1: number, hi: number, width: number): void => {
            const qx0 = ax + (bx - ax) * from / len, qz0 = az + (bz - az) * from / len;
            const qx1 = ax + (bx - ax) * to / len, qz1 = az + (bz - az) * to / len;
            facingQuad(gb,
              gb.vert(qx0, lo0, qz0, nx, 0, nz, u0 + from, v(lo0), width, code),
              gb.vert(qx1, lo1, qz1, nx, 0, nz, u0 + to, v(lo1), width, code),
              gb.vert(qx1, hi, qz1, nx, 0, nz, u0 + to, v(hi), width, code),
              gb.vert(qx0, hi, qz0, nx, 0, nz, u0 + from, v(hi), width, code), nx, 0, nz);
          };
          band(s0, s1, split, split, eave, w);
          const box = BLIND_PARTERS.get(rec.id), hidden = box ? insideBox(ax, az, bx, bz, box) : null;
          const cuts = [s0, ...(hidden ? hidden.map((t) => Math.min(s1, Math.max(s0, t * len))) : []), s1];
          for (let k = 1; k < cuts.length; k++) {
            if (cuts[k] - cuts[k - 1] < 1e-3) continue;
            const mid = (cuts[k] + cuts[k - 1]) / 2 / len, blind = buried || (hidden !== null && mid > hidden[0] && mid < hidden[1]);
            const low = (at: number): number => h0 + (h1 - h0) * (at - s0) / (s1 - s0);
            band(cuts[k - 1], cuts[k], low(cuts[k - 1]), low(cuts[k]), split, blind ? 0 : w);
          }
          continue;
        }
        const divided = crown?.walls.has(i);
        // Na odsazené stěně ponecháme přízemí. Patra nad ním začnou
        // ve stejné výšce jako na sousední společné hraně křídel.
        const recessed = !ri && lower && !raised && !cut && !portal && !open && !profile && !church &&
          len >= MIN_WINDOW_WALL && lower.top - info.base >= PARTER_H && lower.top - info.base < 2 * FLOOR_H &&
          eave - lower.top >= 2.6 &&
          recessedWingWall(r, lower.rec.p, i, nx, nz, outward) ? lower.top - info.base : undefined;
        const centreRows = documentedRows && !ri && !raised && !cut && !portal && !open && !profile &&
          from === undefined && eave > info.base + streetSill + 2.6 ? documentedRows : undefined;
        if ((recalculate && level) || divided || recessed !== undefined || centreRows) {
          // Parter sleduje chodník jako dosud. Nad ním na nižší straně
          // svahu nesmí začít druhá sada oken. Výška 4,65 m kóduje jen
          // přízemí (poslední krok po 5 cm pod prahem 3,3 + 1,4).
          const faceStyle = wallRunStyle(style, runLen, ri !== 0, false);
          const ground = packFacade(FLOOR_H + 1.4 - 0.05, faceStyle);
          const g0 = street ? packAt(ground, walk(f0, x0, z0) - info.base) : ground, g1 = street ? packAt(ground, walk(f1, x1, z1) - info.base) : ground;
          // Chodník na nábřeží leží níž než výškopis pod půdorysem.
          const centreSill = centreRows && rec.id === MASARYK_6 && street
            ? Math.max(walk(f0, x0, z0), walk(f1, x1, z1)) - info.base + UPPER_START : streetSill;
          const sill = recessed ?? (centreRows ? centreSill : divided ? streetSill : split);
          const y = info.base + sill, height = v1 - sill + UPPER_START;
          facingQuad(gb,
            gb.vert(x0, h0, z0, nx, 0, nz, u0 + s0, w0, w, g0),
            gb.vert(x1, h1, z1, nx, 0, nz, u0 + s1, w1, w, g1),
            gb.vert(x1, y, z1, nx, 0, nz, u0 + s1, sill, w, g1),
            gb.vert(x0, y, z0, nx, 0, nz, u0 + s0, sill, w, g0), nx, 0, nz);
          const band = (bottom: number, top: number, h: number) => {
            const upper = packFacade(h, faceStyle);
            facingQuad(gb,
              gb.vert(x0, bottom, z0, nx, 0, nz, u0 + s0, UPPER_START, w, upper),
              gb.vert(x1, bottom, z1, nx, 0, nz, u0 + s1, UPPER_START, w, upper),
              gb.vert(x1, top, z1, nx, 0, nz, u0 + s1, h, w, upper),
              gb.vert(x0, top, z0, nx, 0, nz, u0 + s0, h, w, upper), nx, 0, nz);
          };
          if (divided) {
            band(y, floorDatum, (5 - rows) * FLOOR_H);
            band(floorDatum, eave, (1 + rows) * FLOOR_H);
          } else band(y, eave, centreRows ? centreRows * FLOOR_H : height);
          continue;
        }
        if (lowerEave && !lamb && (!level || eave < floorDatum) && split < v1 && info.base + split > Math.max(h0, h1)) {
          // Pod horní řadou zachováme kód fasády i svislou souřadnici. Dva
          // společné vrcholy drží souvislou omítku a vodorovné šambrány.
          const y = info.base + split;
          const a = gb.vert(x0, h0, z0, nx, 0, nz, u0 + s0, w0, w, pack0);
          const b = gb.vert(x1, h1, z1, nx, 0, nz, u0 + s1, w1, w, pack1);
          const c = gb.vert(x1, y, z1, nx, 0, nz, u0 + s1, split, w, pack1);
          const d = gb.vert(x0, y, z0, nx, 0, nz, u0 + s0, split, w, pack0);
          facingQuad(gb, a, b, c, d, nx, 0, nz);
          facingQuad(gb, d, c,
            gb.vert(x1, eave, z1, nx, 0, nz, u0 + s1, datum, w, pack1),
            gb.vert(x0, eave, z0, nx, 0, nz, u0 + s0, datum, w, pack0), nx, 0, nz);
          continue;
        }
        if (frontFoot !== undefined && (lamb || temple && street)) {
          const y = info.base + frontFoot;
          const ground = packFacade(FLOOR_H + 1.35, wallRunStyle(style, runLen, false, false));
          const g0 = lamb ? pack0 : street ? packStreet(ground, walk(f0, x0, z0) - info.base) : ground;
          const g1 = lamb ? pack1 : street ? packStreet(ground, walk(f1, x1, z1) - info.base) : ground;
          facingQuad(gb,
            gb.vert(x0, h0, z0, nx, 0, nz, u0 + s0, w0, w, g0),
            gb.vert(x1, h1, z1, nx, 0, nz, u0 + s1, w1, w, g1),
            gb.vert(x1, y, z1, nx, 0, nz, u0 + s1, frontFoot, w, g1),
            gb.vert(x0, y, z0, nx, 0, nz, u0 + s0, frontFoot, w, g0), nx, 0, nz);
          const height = 4 * FLOOR_H, upper = packFacade(height, 0), width = (lamb ? 4 : 8) * BAY_W;
          const band = (a: number, b: number, ua: number, ub: number) => {
            const at = (u: number, h: number, v: number, mapped: number) => gb.vert(
              ax + (bx - ax) * u / len, h, az + (bz - az) * u / len, nx, 0, nz, mapped, v, width, upper);
            const quad = (low: number, top: number, v0: number, v1: number) =>
              facingQuad(gb, at(a, low, v0, ua), at(b, low, v0, ub), at(b, top, v1, ub), at(a, top, v1, ua), nx, 0, nz);
            if (!lamb) { quad(y, eave, UPPER_START, height); return; }
            // Z fotografie vychází obdélník okna přibližně 3:2.
            // Mezi podlažími je plné zdivo, na které se rozloží zbytek výšky.
            const pitch = (eave - y) / 3;
            for (let row = 0; row < 3; row++) {
              const floor = (row + 1) * FLOOR_H, base = y + row * pitch;
              const sill = base + 0.25 * pitch, lintel = base + 0.72 * pitch;
              quad(base, sill, row ? floor : UPPER_START, floor + 0.43);
              quad(sill, lintel, floor + 0.43, floor + 3.20);
              if (row < 2) {
                quad(lintel, y + (row + 1) * pitch, floor + 3.20, (row + 2) * FLOOR_H);
                continue;
              }
              // Korunní římsa má jedinou kótu přes všechna zalomení líce.
              // Na původním líci je to barevný pás se stínem pod hranou.
              quad(lintel, eave - 0.36, floor + 3.20, height);
              gb.setColor(tmpG.copy(facade).multiplyScalar(0.82));
              quad(eave - 0.36, eave - 0.25, height, height);
              gb.setColor(tmpG.copy(facade).lerp(WHITE, 0.55));
              quad(eave - 0.25, eave, height, height);
              gb.setColor(facade);
            }
          };
          const surveyed = lamb ? lambAxes.get(i) : undefined;
          const axes = lamb ? surveyed?.axes : temple;
          if (!axes) band(s0, s1, BAY_W, BAY_W);
          else for (const [k, axis] of axes.entries()) {
            const start = k ? (axes[k - 1] + axis) * len / 2 : 0;
            const end = k + 1 < axes.length ? (axis + axes[k + 1]) * len / 2 : len;
            const a = Math.max(start, s0), b = Math.min(end, s1);
            if (a >= b) continue;
            const first = surveyed?.first ?? (i === 13 ? 0 : templeAxes[0].length);
            const center = (first + k + 0.5) * BAY_W;
            const scale = lamb ? 1.16 : 1.18;
            const mapped = (u: number) => center + scale * (u - axis * len);
            if (!lamb) { band(a, b, mapped(a), mapped(b)); continue; }
            // Ostění se vejde do jednoho líce. Odskoky u arkýře
            // zůstanou omítnuté a krajní plné zdivo neopakuje okno.
            const half = BAY_W / 2 - 0.08;
            const left = axis * len - half / scale, right = axis * len + half / scale;
            const cuts = [a, ...[left, right].filter(u => u > a + 1e-3 && u < b - 1e-3), b];
            const at = (u: number) => Math.max(center - half, Math.min(center + half, mapped(u)));
            for (let j = 1; j < cuts.length; j++) band(cuts[j - 1], cuts[j], at(cuts[j - 1]), at(cuts[j]));
          }
          continue;
        }
        // V Josefově by pokračování původní rozteče uřízlo poslední okno.
        // Nad původním okapem začínají dvě celá patra bez dalšího parteru.
        // Na Klárově zbývá nad římsou jen 1,24 m omítky, na Tržišti 0,39 m a v Rytířské 0,72 m.
        // Pás bez oken zachová výlohu i všechny řady pod původní římsou.
        if (keepLowerFloors && !lowerEave && info.iprRoof) {
          const y = floorDatum, cut = y - info.base, height = FLOOR_H + eave - y;
          const plain = rec.id === 69196 || rec.id === 173673110 || rec.id === 29169206 || rec.id === 30751773 || rec.id === 182783342 || rec.id === 27859076 || rec.id === 179173598 || rec.id === 60020 ||
            rec.id === 70485 || rec.id === 75095 || rec.id === 2318356 || rec.id === 27909063 ||
            rec.id === 30094130 || rec.id === 512579220 || rec.id === 30158144 || rec.id === 556379477 ||
            rec.id === 31617386 || rec.id === 179172304 ||
            rec.id === 295828 || rec.id === 518304500 || rec.id === 5322093 ||
            rec.id === 511462519 || rec.id === 559083008 || rec.id === 73208 ||
            rec.id === 30824387 || rec.id === KLAROV_CORNICE || rec.id === TRZISTE_CORNICE;
          const upper = plain ? 0 : packFacade(height, wallRunStyle(style, runLen, false, i === info.orielEdge));
          const start = PARTER_H + 0.05; // první krok mřížky fasády nad prahem shaderu
          facingQuad(gb,
            gb.vert(x0, h0, z0, nx, 0, nz, u0 + s0, w0, w, pack0),
            gb.vert(x1, h1, z1, nx, 0, nz, u0 + s1, w1, w, pack1),
            gb.vert(x1, y, z1, nx, 0, nz, u0 + s1, cut, w, pack1),
            gb.vert(x0, y, z0, nx, 0, nz, u0 + s0, cut, w, pack0), nx, 0, nz);
          if (crown && Math.fround(eave) === Math.fround(y)) continue;
          const width = plain ? 0 : w;
          facingQuad(gb,
            gb.vert(x0, y, z0, nx, 0, nz, u0 + s0, start, width, upper),
            gb.vert(x1, y, z1, nx, 0, nz, u0 + s1, start, width, upper),
            gb.vert(x1, eave, z1, nx, 0, nz, u0 + s1, height, width, upper),
            gb.vert(x0, eave, z0, nx, 0, nz, u0 + s0, height, width, upper), nx, 0, nz);
          continue;
        }
        // Saský portál v Mostecké. Jeho korunní římsa překrývá okno
        // v první řadě východního pole. Pod římsou zůstanou výlohy.
        if (rec.id === 518346584 && i === 7 && street && shop && !raised &&
            !info.iprRoof && !cut && !open && !portal && from === undefined) {
          const bay = snapFacade(runLen) / bayCount(runLen);
          const centre = 7.5 * bay - u0;
          const left = centre - 0.92, right = centre + 0.92;
          const r0 = streetRise(walk(f0, x0, z0) - info.base), r1 = streetRise(walk(f1, x1, z1) - info.base);
          const low = Math.max(r0, r1) + 3.47; // nad nadsvětlíky výloh
          const height = snapFacade(v1);
          const high = FLOOR_H + (height - FLOOR_H) / floorCount(height);
          if (left > s0 && right < s1 && low < high && high < v1) {
            const at = (u: number, v: number, width: number) => {
              const t = u / len;
              const code = u === s0 ? pack0 : u === s1 ? pack1 : packAt(pack, r0 + (r1 - r0) * t);
              return gb.vert(ax + (bx - ax) * t, info.base + v, az + (bz - az) * t,
                nx, 0, nz, u0 + u, v, width, code);
            };
            const band = (a: number, b: number, lo: number, hi: number, width = w) =>
              facingQuad(gb, at(a, lo, width), at(b, lo, width), at(b, hi, width), at(a, hi, width), nx, 0, nz);
            band(s0, s1, w0, low);
            band(s0, left, low, high);
            band(left, right, low, high, ARCADE_WALL);
            band(right, s1, low, high);
            band(s0, s1, high, v1);
            continue;
          }
        }
        if (windowCuts.length) {
          // Zachovej původní sklon chodníku i při dělení stěny podle šířky okna.
          // Interpolujeme výšky, nikoli kódy, které obsahují také styl a výšku domu.
          const r0 = street ? streetRise(walk(f0, x0, z0) - info.base) : 0;
          const r1 = street ? streetRise(walk(f1, x1, z1) - info.base) : 0;
          const riseAt = (u: number) => streetRise(r0 + (r1 - r0) * (u - s0) / (s1 - s0));
          const bandPack = (u: number) => u === s0 ? pack0 : u === s1 ? pack1 : packStreet(pack, riseAt(u));
          const cuts = [s0, ...windowCuts.flatMap((win) => [win.a, win.b]).filter((u) => u > s0 + 1e-3 && u < s1 - 1e-3), s1].sort((p, q) => p - q);
          // Kraje obytných oken včetně rámů. Dveře i výlohy mají vlastní plán.
          const clipped = !raised && !shop && !profile ? parterOpenings(runLen, false).filter((o) =>
            o.y0 === WINDOW.trimSill && (o.u0 < u0 + s0 - 0.001 || o.u1 > u0 + s1 + 0.001)) : [];
          const band = (a: number, b: number, y0: number, y1: number, width: number, upper = false) => {
            if (b - a < 1e-3 || y1 - y0 < 0.005) return;
            const fa = a / len, fb = b / len;
            const xa = ax + (bx - ax) * fa, za = az + (bz - az) * fa;
            const xb = ax + (bx - ax) * fb, zb = az + (bz - az) * fb;
            const pa = upper ? pack : bandPack(a), pb = upper ? pack : bandPack(b);
            facingQuad(gb,
              gb.vert(xa, y0, za, nx, 0, nz, u0 + a, y0 - info.base, width, pa),
              gb.vert(xb, y0, zb, nx, 0, nz, u0 + b, y0 - info.base, width, pb),
              gb.vert(xb, y1, zb, nx, 0, nz, u0 + b, y1 - info.base, width, pb),
              gb.vert(xa, y1, za, nx, 0, nz, u0 + a, y1 - info.base, width, pa), nx, 0, nz);
          };
          for (let k = 0; k + 1 < cuts.length; k++) {
            const a = cuts[k], b = cuts[k + 1], mid = (a + b) / 2;
            const win = windowCuts.find((item) => mid >= item.a - 1e-4 && mid <= item.b + 1e-4);
            const top = win ? Math.min(eave - 0.02, win.omit ? info.base + win.rowTop : win.cut) : h0;
            // Omítka pod parapetem nesmí ukrojit nadpraží ani sklo v přízemí.
            const plainFrom = raised ? h0 : Math.max(h0, info.base + PARTER_H + Math.max(riseAt(a), riseAt(b)));
            const blocked = win && clipped.some((o) => o.u1 > u0 + a && o.u0 < u0 + b);
            const groundBand = (end: number) => {
              if (!blocked) return band(a, b, h0, end, w);
              const low = info.base + Math.min(riseAt(a), riseAt(b)) + WINDOW.trimSill - 0.02;
              const high = info.base + Math.max(riseAt(a), riseAt(b)) + WINDOW.trimTop + 0.02;
              band(a, b, h0, low, w);
              band(a, b, low, high, ARCADE_WALL);
              band(a, b, high, end, w);
            };
            if (!raised && (!win || top <= plainFrom + 0.005)) { groundBand(eave); continue; }
            if (win && top > plainFrom + 0.005) band(a, b, plainFrom, top, 0);
            if (!raised && plainFrom > h0 + 0.005) groundBand(plainFrom);
            // Nad společným parapetem použij stejný počátek patra jako nad obloukem.
            band(a, b, win ? Math.max(h0, top) : h0, eave, w, !!win);
          }
        } else {
          const a = gb.vert(x0, h0, z0, nx, 0, nz, u0 + s0, w0, w, pack0);
          const b = gb.vert(x1, h1, z1, nx, 0, nz, u0 + s1, w1, w, pack1);
          const c = gb.vert(x1, eave, z1, nx, 0, nz, u0 + s1, v1, w, pack1);
          const d = gb.vert(x0, eave, z0, nx, 0, nz, u0 + s0, v1, w, pack0);
          // pořadí vrcholů podle normály: (a, c, b) má přední stranu ve směru (dz, -dx), (a, b, c) opačně
          if (outward) { gb.tri(a, c, b); gb.tri(a, d, c); } else { gb.tri(a, b, c); gb.tri(a, c, d); }
        }
      }
      gb.passageLimits = undefined;
      const sillSpan = info.arcades?.find((a) => a.edge === i);
      const sillLift = !!arc && !!info.streetHeight && !!sillSpan && arcadeSink(rec.p, sillSpan, info.base, info.streetHeight) > ARCADE_SINK;
      if (sillLift && sillSpan && w > 0) {
        const shaderEave = pack > 0 ? pack - STYLE_FLAG * Math.floor(pack / STYLE_FLAG) : v1;
        const count = bayCount(runLen), bay = snapFacade(runLen) / count;
        gb.setColor(tmpG.copy(facade).multiplyScalar(0.92));
        for (let axis = 0; axis < count; axis++) {
          const cu = u0 + (axis + 0.5) * bay;
          const a = Math.max(0, cu - u0 - ARCADE_WINDOW_HALF), b = Math.min(len, cu - u0 + ARCADE_WINDOW_HALF);
          if (b < sillSpan.t0 || a > sillSpan.t1 || b - a < 0.2) continue;
          const cut = arcadeWindowCut(rec.p, sillSpan, info.base, info.streetHeight, a, b);
          if (arcadeWindowLeft(cut - info.base, shaderEave).left < 0.9) continue;
          const fa = a / len, fb = b / len;
          const xa = ax + (bx - ax) * fa, za = az + (bz - az) * fa;
          const xb = ax + (bx - ax) * fb, zb = az + (bz - az) * fb;
          const ox = nx * 0.07, oz = nz * 0.07;
          facingQuad(gb,
            gb.vert(xa + ox, cut - 0.12, za + oz, nx, 0, nz, u0 + a, cut - 0.12 - info.base, 0, pack),
            gb.vert(xb + ox, cut - 0.12, zb + oz, nx, 0, nz, u0 + b, cut - 0.12 - info.base, 0, pack),
            gb.vert(xb + ox, cut, zb + oz, nx, 0, nz, u0 + b, cut - info.base, 0, pack),
            gb.vert(xa + ox, cut, za + oz, nx, 0, nz, u0 + a, cut - info.base, 0, pack), nx, 0, nz);
        }
        gb.setColor(facade);
      }
      if (wiehl) {
        wiehlFront(gb, info.base, rec.p, i, eave, portal);
        gb.setColor(facade);
        u += len;
        continue;
      }
      if (smetana) {
        smetanaFront(gb, info.base, rec.p, i, eave);
        gb.setColor(facade);
        u += len;
        continue;
      }
      if (flooded.length) gb.flood(wallStart, wallFaces, flooded, info.base);
      if (gb.party) {
        // Vchod v jiné stěně neotevírá zadní stěnu. Na této hraně
        // musí být vodorovný základ i koruna po celé délce.
        // Zděná stěna kostela vedeného v OSM jako dům je stejný obdélník jako u domu, společnou zeď proto dál vynechá.
        const eligible = (gb.party.continuous || (!ri && !info.passage)) &&
          !cut && !flooded.length && !shop && !rec.minH && !isChurchBuilding(rec) && !arc && !profile &&
          !portal && !open &&
          !info.freeEdges?.has(i) && i !== info.orielEdge && info.iprRoof?.internalEdge === undefined &&
          (gb.v - wallStart === 4 || gb.v - wallStart === 8);
        gb.party.add(ax, az, bx, bz, { owner: rec.id, outward, eligible, low: Math.fround(yBase),
          high: Math.fround(eave), start: wallStart, end: gb.v }, info.iprRoof?.joins);
      }
      u += len;
    }
  }
  if (colloredo) {
    colloredoFront(gb, rec.id, rec.p, info.streetHeight?.(-482.69, 167.5) ?? info.base, defaultEave, yBase);
    gb.setColor(facade);
  }
  if (info.passage && info.streetHeight) addPassage(gb, info.passage, info.streetHeight, yBase, rec.id === ARCHBISHOP ? passageStone : colloredo ? colloredoPlaster : facade);
  if (arc) info.arcades!.forEach((s, k) => addArcade(gb, rec.p, s, arc.walls[k], info.base, yBase, colloredo ? colloredoPlaster : facade, rearShops?.get(s), info.streetHeight));
  if (rec.id === TUSCAN) tuscanFront(gb, rec.p, defaultEave, !!info.iprRoof);
  if (rec.id === MARTINICKY) martinickyFront(gb, rec.p);
  if (rec.id === ARCHBISHOP) archbishopFront(gb, rec.p, defaultEave);
  if (rec.id === CLAM_GALLAS) clamGallasPanes(gb, CLAM_GLASS, MODEL_PANE);
  if (kounicky) kounickyFacade(gb, rec.p, defaultEave, kounickyGround);
  if (info.iprRoof && edges) {
    const lambTop = rec.id === KAMENNY_BERANEK ? eaves?.[0][1] : undefined;
    if (lambTop !== undefined) lambAttic(gb, info, lambTop);
    const roof = reduceEaves && !local ? flatEaves(info.iprRoof, edges) : info.iprRoof;
    addIprRoof(gb, roof, facade, roofCol, COVER[st.covering], edges, undefined,
      crown?.levels ?? local?.levels ?? (raisedWalls.length ? frontLevels(roof.joins, raisedWalls, roof.eave) : undefined), rec.id, raisedWalls.length > 0,
      undefined, iprFlatPart(roof, rec, st), upperFronts);
    if (lambTop !== undefined) stoneLambFacade(gb, rec.p, info.base + 3.85, lambTop);
    if (rec.id === WIEHL) wiehlRoof(gb, rec.p, roof.eave);
    if (rec.id === SMETANA) smetanaRoof(gb, rec.p, roof.eave);
    if (rec.id === LAZANSKY) palaceDormers(gb, info.base);
    return;
  }
  const eave = defaultEave;
  if (rec.id === KORUNA) return korunaRoof(gb, info.base);
  if (rec.id === WIEHL) wiehlRoof(gb, rec.p, eave);
  if (rec.id === SMETANA) smetanaRoof(gb, rec.p, eave);
  if (rec.id === BARRACKS || rec.id === JOSEPH) squareFront(gb, rec.id, rec.p, info.base, eave);
  if (rec.id === TRCKA) {
    trckaFront(gb, info.base, rec.p, ARCADE_WALL);
    trckaRoof(gb, rec.p, info.base, roofCol, COVER[st.covering]);
    return;
  }
  if (rec.id === TYN_SCHOOL) {
    schoolFront(gb, info.base, rec.p, ARCADE_WALL);
    schoolRoof(gb, rec.p, info.base, roofCol, COVER[st.covering]);
    return;
  }
  if (hallRidge) {
    addBlockRidge(gb, rec.p, hallRidge, eave, info.top, facade, roofCol, true, undefined, COVER[st.covering]);
    return;
  }
  // průčelní štít nad okapem (měšťanský dům do ulice): o něco vyšší než střecha za ním, nejvýš 0,62 šířky průčelí.
  // U střechy po křídlech rozhoduje hřeben křídla za průčelím, nad nižším by štít trčel jako volná deska.
  const ridge = info.gableEdge === undefined || apex || colloredo && colloredoStreetEdge(rec.id, rec.p, info.gableEdge) ? 0 : gableRidge(rec, st.area, info.gableEdge, roofH);
  if (rec.id !== WIEHL && rec.id !== SMETANA && rec.id !== BARRACKS && rec.id !== JOSEPH && info.gableEdge !== undefined && !apex && (!church || IPR_ROOF_CHURCHES.has(rec.id)) && ridge >= 2.5) {
    const p = rec.p, n = p.length / 2, i = info.gableEdge, j = (i + 1) % n;
    const ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1];
    const len = Math.hypot(bx - ax, bz - az);
    let nx = (bz - az) / len, nz = -(bx - ax) / len;
    if (ringArea(p) <= 0) { nx = -nx; nz = -nz; }
    const H = Math.min(ridge + 0.6, len * 0.62);
    if (H >= 2.5 && !surveyedCornerCode(outerProfile?.code ?? 0, true, ax, az, bx, bz)) addGable(gb, ax, az, bx, bz, nx, nz, eave, H, Math.floor(hash01(rec.id * 5 + 3) * 3), facade, info.base, style);
  }
  if (cornerRoof) emitSurveyedRoof(gb, cornerRoof, eave, st.facade);
  // střecha
  const startRoof = gb.v;
  const mark = COVER[st.covering];
  if (glassDome) { addGlassDome(gb, rec.p, eave, info.top, info.base); return; }
  if (apex) {
    gb.setColor(roofCol);
    apexRoof(gb, rec.p, eave, info.top, mark);
    gb.roofSnow(startRoof, eave);
    return;
  }
  gb.setColor(roofCol);
  const elevator = elevatorRoofOpening(rec);
  const capMark = st.surface ? FLAT_COVER[st.surface] : mark;
  if (elevator) roofCapPolygon(gb, elevator, [], eave, capMark);
  if (roofH > 0 && hip(gb, rec, st, eave, roofH, mark, !church && !rec.minH)) {
    gb.roofSnow(startRoof, eave);
    return;
  }
  if (roofShape === 'flat' && !rec.minH && !rec.holes?.length && area >= 65 && !church) gb.flat.push(...flatBoxes(rec.p, info.top, st.kind));
  roofCapPolygon(gb, rec.p, rec.holes ?? [], roofH > 0 ? eave : info.top, capMark);
}

/** Pochozí trojúhelníky náhradní krytiny z OSM. IPR střechy dodá packWalkableRoofFaces přímo z modelu. */
export function buildWalkableRoofSupport(info: PlacedBuilding): Float32Array | null {
  const { rec } = info;
  if (rec.id === MORZIN || isVinohradyTheatre(rec.id) || isFlorencMuseum(rec.id) || rec.id === KORUNA || isAntonin(rec.id) || rec.id === BURGRAVE_WALL || strakaDome(rec) || isPetrinChurch(rec.id) || rec.id === LETNA_CHATEAU || tollhousePart(rec.id)) {
    const roof = new Builder(true);
    if (rec.id === MORZIN) morzinRoof(roof);
    else if (isVinohradyTheatre(rec.id)) vinohradyTheatre(roof, rec.id, undefined, true);
    else if (isFlorencMuseum(rec.id)) florencMuseum(roof, rec.id, undefined, true);
    else if (rec.id === KORUNA) korunaRoof(roof, info.base, undefined, true);
    else if (rec.id === BURGRAVE_WALL) burgraveWall(roof, rec.p, info.base, info.top);
    else if (tollhousePart(rec.id)) drawTollhouse(roof, rec.id, undefined, 'roof');
    else if (rec.id === LETNA_CHATEAU) letnaChateau(roof, info.base, undefined, true);
    else if (isAntonin(rec.id)) antonin(roof, rec.id, info.base, undefined, true);
    else if (isPetrinChurch(rec.id)) petrinChurch(roof, rec.id, info.base, undefined, true);
    else strakaRoof(roof, rec, info.base, info.top, undefined, true);
    for (let i = 0; i < roof.i; i += 3) {
      const [a, b, c] = roof.idx.subarray(i, i + 3);
      if (roof.nor[a * 3 + 1] > 0) roof.supportTriangle(a, b, c);
    }
    return Float32Array.from(roof.roofSupport);
  }
  if (rec.id === BURGRAVE) return burgraveRoof();
  if (rec.id === PRACHARNA) return powderRoof();
  if (info.iprRoof || info.wall || isHiddenBuilding(rec) || info.canopyPosts === null || isCityWall(rec)) return null;
  if (isCastle(rec.id)) {
    const roof = new Builder(true);
    addCastle(roof, rec, undefined, true);
    return roof.roofSupport.length ? Float32Array.from(roof.roofSupport) : null;
  }
  const st = buildingStyle(rec);
  const hallRidge = st.hallRise ? blockRidge(rec.p, 0, ringArea(rec.p) > 0) : null;
  let roofH = facadeRoofHeight(rec, st, hallRidge);
  const apex = APEX_ROOFS.has(st.roofShape) && !rec.holes?.length;
  const elevator = elevatorRoofOpening(rec);
  if (!apex && roofH <= 0 && !elevator) return null; // ploché střechy se už indexují jako polygon
  if (isOpenCanopy(rec)) roofH = canopyRise(rec, roofH);
  const church = stoneWalls(rec, st.area) !== '';
  const yBase = (rec.minH ?? 0) > 0 ? info.base + (rec.minH as number) : info.base - 3;
  const turret = church && apex && (rec.minH ?? 0) > 0 && st.area < TURRET_MAX_AREA;
  if (turret) roofH = (info.top - yBase) * 0.5;
  if ((rec.minH ?? 0) > 0) roofH = raisedRoofHeight(rec, st.roofShape, roofH, info.top - yBase);
  const eave = fallbackEave(info, roofH), mark = COVER[st.covering];
  const gb = new Builder(true);
  gb.setColor(tmpR.set(st.roof));
  if (elevator) roofCapPolygon(gb, elevator, [], eave, mark, true);
  if (rec.id === TRCKA) {
    trckaRoof(gb, rec.p, info.base, tmpR, mark);
  } else if (rec.id === TYN_SCHOOL) {
    schoolRoof(gb, rec.p, info.base, tmpR, mark);
  } else if (hallRidge) {
    addBlockRidge(gb, rec.p, hallRidge, eave, info.top, tmpC.set(st.facade), tmpR.set(st.roof), true, undefined, mark, true);
  } else if (apex) {
    apexRoof(gb, rec.p, eave, info.top, mark, true);
  } else if (roofH <= 0 || !hip(gb, rec, st, eave, roofH, mark, !church && !rec.minH, true)) { // s prvky jako kresba: podle nich se volí tvar valby
    roofCapPolygon(gb, rec.p, rec.holes ?? [], eave, st.surface ? FLAT_COVER[st.surface] : mark, true);
  }
  return gb.roofSupport.length ? Float32Array.from(gb.roofSupport) : null;
}

/** Kolizní dávka: XYZ×3 pro každý horní trojúhelník šikmé střechy. */
export function packWalkableRoofFaces(list: PlacedBuilding[], skip?: (info: PlacedBuilding) => boolean): Float32Array | undefined {
  const packed: number[] = [];
  for (let i = 0; i < list.length; i++) {
    const info = list[i];
    if (info.rec.id !== MORZIN && info.rec.id !== BURGRAVE && info.rec.id !== PRACHARNA && !tollhousePart(info.rec.id) && skip?.(info)) {
      // Střechu IPR neopisovat výškou domu ani obrysem OSM: použít stejné nosné trojúhelníky,
      // které vykresluje LOD0. Dekorativní detaily, spoje a svislé hrany nejsou pochozí plocha.
      for (const face of info.iprRoof?.near ?? []) for (const [x, y, z] of face) packed.push(x, y, z);
      continue;
    }
    const faces = buildWalkableRoofSupport(info);
    if (!faces) continue;
    for (let j = 0; j < faces.length; j += 9) packed.push(faces[j], faces[j+1], faces[j+2],
      faces[j+3], faces[j+4], faces[j+5], faces[j+6], faces[j+7], faces[j+8]);
  }
  return packed.length ? Float32Array.from(packed) : undefined;
}

function hip(gb: Builder, rec: BuildingRec, st: ReturnType<typeof buildingStyle>, eave: number, roofH: number,
  mark: number, details: boolean, walkable = false, winged = true) {
  const measured = splitRidge(rec);
  if (measured) {
    addSplitRidge(gb, measured, eave, eave + roofH, mark, walkable);
    return true;
  }
  const { area, roofShape } = st;
  const allOrig: ArrayLike<number>[] = [rec.p, ...(rec.holes ?? [])];
  // členitý obrys (U Zlatého jednorožce: 35 bodů a dvůr): posunutý obrys se protne, střecha se proto staví po křídlech;
  // když ani ty nejdou, menší posun se stejným sklonem (nižší střecha), jinak plochá. U domu se známou kótou s tím roofH už počítá.
  const f = hipShare(rec, area), wings = winged && f < 1 ? wingsOf(rec) : null;
  if (wings) {
    addWings(gb, wings, eave, roofH, mark, walkable);
    return true;
  }
  const allIn = f ? hipRings(rec, roofInset(rec.p, area) * f) : null;
  if (!allIn) return false;
  const top = eave + roofH * (rec.fixedTop ? 1 : f);
  const items = details ? roofDetails(rec.p, allIn[0], eave, top, rec.id, st.kind, roofShape) : [];
  // tatáž valba bez zubů obrysu do 1 m, když vyjde levněji a komíny, vikýře i okna na ní mají kde sedět
  const plain = winged ? plainHip(rec, roofInset(rec.p, area) * f) : null;
  const seated = plain && seatDetails(items, plain, eave, (top - eave) / plain.depth);
  if (plain && seated) {
    gb.roofs.push(...seated);
    addWings(gb, plain, eave, top - eave, mark, walkable);
    return true;
  }
  gb.roofs.push(...items);
  for (let ri = 0; ri < allOrig.length; ri++) slopeRing(gb, allOrig[ri], allIn[ri], eave, top, ri === 0, mark, walkable);
  roofCapPolygon(gb, allIn[0], allIn.slice(1), top, mark, walkable);
  return true;
}

// D139. Výšky terénu patří ke stejnému ověřenému snímku jako obrys.
// Špičku křídla určuje původní vrchol OSM. Z IPR se zde nic nedopočítává.
// Ověřený je tvar bez střechy po křídlech (wingRoof.ts), na něj navazuje model IPR; jiný by odmítl celou dlaždici.
export function originalWing(rec: BuildingRec, base: number): Wing | undefined {
  const step = rec.id === 2122812 || rec.id === 27820693;
  const proof = rec.id === 27820693 ? { tip: 2, segments: 1, base: 5.182000225067165, max: 5.456000026702895, h: 17.5, pitched: true }
    : step ? { tip: 7, segments: 4, base: 1.954000233173431, max: 2.1000001430511475, h: 14.2, pitched: false }
    : rec.id === 31518926 ? { tip: 2, segments: 1, base: 41.18849456741269, max: 43.125682721562785, h: 14.2, pitched: true }
    : rec.id === 30765096 ? { tip: 32, segments: 2, base: 3.6206000646590866, max: 4.400000095367431, h: 7.6, pitched: false }
    : rec.id === 31777120 ? { tip: 19, segments: 4, base: 17.0619302521137, max: 19.42902060066714, h: 17.5, pitched: false }
    : undefined;
  if (!proof) return;
  if (rec.h !== proof.h || (rec.holes?.length ?? 0) !== (rec.id === 2122812 ? 1 : 0) || Math.fround(base) !== Math.fround(proof.base)) throw new Error('Změněná výška křídla.');
  const gb = new Builder(), st = buildingStyle(rec);
  const rise = facadeRoofHeight(rec, st), eave = proof.max + rec.h - rise;
  if (!(rise > 0) || hip(gb, rec, st, eave, rise, COVER[st.covering], false, false, false) !== proof.pitched)
    throw new Error('Změněná původní krytina.');
  if (!proof.pitched) roofCapPolygon(gb, rec.p, rec.holes ?? [], eave, COVER[st.covering]);
  return { ...(step && { step }), tip: proof.tip, segments: proof.segments, eave, pitched: proof.pitched, pos: gb.pos, ext: gb.ext, nor: gb.nor, index: gb.idx.subarray(0, gb.i) };
}

/** U štítu i vnitřního styku může jeden konec dosednout na spodní hranu.
 * Orientaci druhé poloviny proto nesmí určit nulový trojúhelník. */
function iprWall(gb: Builder, a: P3, b: P3, lowA: number, lowB: number, nx: number, nz: number, tile?: [number, number],
  band?: WindowBand): void {
  const [u, v] = tile ?? PLAIN;
  const vert = ([x, , z]: P3, y: number) => band
    ? gb.vert(x, y, z, nx, 0, nz, band.u(x, z), UPPER_START + y - lowA, band.width, band.pack)
    : gb.vert(x, y, z, nx, 0, nz, u, v, tile ? 1 : 0);
  const i = vert(a, lowA), j = vert(b, lowB), k = vert(b, b[1]), l = vert(a, a[1]);
  // (AB × svislice) · n pro každou polovinu zvlášť, až po zaokrouhlení ve Float32.
  const p = gb.pos;
  const side = (p[j * 3] - p[i * 3]) * nz - (p[j * 3 + 2] - p[i * 3 + 2]) * nx;
  const atB = side * (p[k * 3 + 1] - p[j * 3 + 1]);
  const atA = side * (p[l * 3 + 1] - p[i * 3 + 1]);
  if (atB > 0) gb.tri(i, j, k);
  else if (atB < 0) gb.tri(i, k, j);
  if (atA > 0) gb.tri(i, k, l);
  else if (atA < 0) gb.tri(i, l, k);
}

type IprFill = {
  a: P3; b: P3; nx: number; nz: number; eave: number;
  fan?: { top: P3[]; pivot: number; flip: boolean };
};

/** Výplně nad okapem v pořadí obvodu. Výběr pásů je společný pro kreslení
 * i pro spojení s fasádou v přehledu, aby obě cesty viděly stejné vějíře. */
function iprFills(roof: IprRoof, edges: IprWallEdges, tile?: [number, number],
  levels?: ReadonlyMap<IprRoof['joins'][number], number>, owner?: number, fans = false): IprFill[] {
  const joins = tile ? roof.farJoins : roof.joins;
  // U společného řezu může teprve vyšší místní koruna zdi zúžit
  // celý štít na klín pod 1 mm. Rozhoduje zbývající výška ve Float32.
  const localCut = levels && owner !== undefined && sharedPanels(owner);
  const joinAtLevel = localCut && hasCorniceReturn(owner);
  const out: IprFill[] = [];
  for (let i = 0; i < joins.length; i++) {
    const { a, b, nx, nz } = joins[i];
    const eave = levels?.get(joins[i]) ?? roof.eave;
    if (localCut ? Math.fround(Math.max(a[1], b[1])) <= Math.fround(eave) : !hasIprFill(joins[i], eave)) continue;
    // Profil štítu má po společném řezu více krátkých intervalů.
    // Spojit lze jen stejnou patu uvnitř jediné stěny.
    const fan = levels && !joinAtLevel && !edges.profiles && !fans ? undefined : edges.fan(joins, i, eave, levels);
    if (!fan) {
      out.push({ a, b, nx, nz, eave });
      continue;
    }
    out.push({ a, b, nx, nz, eave, fan: { top: fan.top, pivot: fan.pivot, flip: fan.flip } });
    i = fan.last;
  }
  return out;
}

/** Plochá podle modelu IPR: aspoň 70 % půdorysu střechy má sklon pod 8° (stejně jako tools/lib/roofHeights.mjs). */
export function iprFlat(roof: Pick<IprRoof, 'near'>): boolean {
  let all = 0, flat = 0;
  for (const points of roof.near) {
    const [nx, ny, nz] = roofNormal(points), plan = Math.abs(ny);
    all += plan;
    if (Math.hypot(nx, nz) < plan * FLAT_TAN) flat += plan;
  }
  return all > 0 && flat >= all * 0.7;
}

/** Převážně plochá střecha podle IPR: její vodorovné části mají místo tašek a plechu hladký pás. */
interface FlatPart { color: Color; ux: number; uz: number }

/** Pás po delší straně domu. Kde hra bez modelu IPR kreslí tašky, zůstane jejich barva zašlá, aby se při přechodu LOD neměnila skokem. */
function iprFlatPart(roof: IprRoof, rec: PlacedBuilding['rec'], st: ReturnType<typeof buildingStyle>): FlatPart | undefined {
  if (rec.rm?.trim() || st.covering !== 'tile' && st.covering !== 'metal' && !(st.covering === 'slate' && rec.roofColour) || !iprFlat(roof)) return;
  let ux = 1, uz = 0, longest = 0;
  for (let i = 0; i < rec.p.length; i += 2) {
    const j = (i + 2) % rec.p.length, dx = rec.p[j] - rec.p[i], dz = rec.p[j + 1] - rec.p[i + 1], len = Math.hypot(dx, dz);
    if (len > longest) { longest = len; ux = dx / len; uz = dz / len; }
  }
  const color = new Color(st.roof);
  return { color: st.covering === 'tile' ? color.lerp(new Color(FLAT_ROOF), 0.45) : color, ux, uz };
}

function addIprRoof(gb: Builder, roof: IprRoof, facade: Color, color: Color, mark: number, edges: IprWallEdges,
  tile?: [number, number], levels?: ReadonlyMap<IprRoof['joins'][number], number>, owner?: number,
  fans = false, fills = iprFills(roof, edges, tile, levels, owner, fans), flatPart?: FlatPart, fronts?: UpperFront[]): void {
  gb.setColor(facade);
  const start = gb.v;
  const windows = fronts?.length ? upperWindows(fills, fronts) : undefined;
  for (const fill of fills) {
    const { a, b, nx, nz, eave, fan } = fill;
    const band = windows?.get(fill);
    if (!fan) {
      iprWall(gb, a, b, eave, eave, nx, nz, tile, band);
      continue;
    }
    const { top, pivot, flip } = fan;
    const [u, v] = tile ?? PLAIN;
    const vert = ([x, y, z]: P3, h = y) => band
      ? gb.vert(x, h, z, nx, 0, nz, band.u(x, z), UPPER_START + h - eave, band.width, band.pack)
      : gb.vert(x, h, z, nx, 0, nz, u, v, tile ? 1 : 0);
    const tri = (l: number, r: number, t: number) => flip ? gb.tri(l, t, r) : gb.tri(l, r, t);
    const end = top.length - 1, left = vert(a, eave), right = vert(top[end], eave);
    const high = top.map((p, k) => Math.fround(p[1]) === Math.fround(eave) ? (k === 0 ? left : right) : vert(p));
    tri(left, right, high[pivot]);
    for (let k = 0; k < end; k++) {
      if (high[k] === left || high[k + 1] === right) continue;
      tri(k < pivot ? left : right, high[k + 1], high[k]);
    }
  }
  if (owner !== undefined) gb.party?.fills(owner, start, gb.v);
  const steps = gb.v;
  if (owner === LAZANSKY) gb.setColor(color);
  for (const { a, b, lowA, lowB, nx, nz } of tile ? roof.farRisers : roof.risers) {
    iprWall(gb, a, b, lowA, lowB, nx, nz, tile);
  }
  if (!tile && gb.v > steps) gb.steps.push(gb.houseStart, steps, gb.v);
  gb.setColor(color);
  const startRoof = gb.v;
  const tuscan = owner === TUSCAN;
  // zblízka jsou rovné plochy bez vnitřních hran, vikýře a vzdálená úroveň zůstávají po trojúhelnících
  const single = (points: IprRoof['near'][number]) => ({ points, tris: [[0, 1, 2]], source: points });
  for (const { points, tris, source } of tile ? roof.far.map(single)
    : owner !== undefined && EXACT_ROOFS.has(owner) ? [...roof.near, ...roof.details].map(single)
    : [...joinRoofFaces(roof.near, t => !!roof.wing?.has(t) || tuscan && tuscanPavilionRoof(t)), ...roof.details.map(single)]) {
    const [nx, ny, nz] = roofNormal(source);
    const l = Math.hypot(nx, ny, nz), slope = Math.hypot(nx, nz);
    if (l < 1e-6) continue;
    const level = flatPart && slope < Math.abs(ny) * FLAT_TAN ? flatPart : undefined;
    const [ux, uz] = level ? [level.ux, level.uz] : slope > 1e-6 ? [-nz / slope, nx / slope] : [1, 0];
    const pavilion = tuscan && tuscanPavilionRoof(source);
    if (flatPart || tuscan) gb.setColor(pavilion ? tuscanCopper : level?.color ?? color);
    // Stejná mez jako v makeLodMaterial, po uložení normály do Float32.
    // Strmá krytina je v LOD1 slepá stejně jako štít.
    const covering = pavilion ? COVER.copper : level ? FLAT_COVER.membrane : mark;
    const flag = tile ? Number(Math.abs(Math.fround(ny / l)) < 0.3) : covering;
    const v = gb.v;
    const original = !tile && roof.wing?.get(source);
    for (let i = 0; i < points.length; i++) {
      const [x, y, z] = points[i];
      if (original) {
        gb.vert(x, y, z, ...original.normal, ...original.uv[i], covering);
        continue;
      }
      gb.vert(x, y, z, nx / l, ny / l, nz / l, tile?.[0] ?? (x * ux + z * uz),
        tile?.[1] ?? (-1 - Math.max(0, y - roof.eave) - Math.abs(x * uz - z * ux) * Math.abs(ny / l)), flag);
    }
    for (const [a, b, c] of tris) gb.tri(v + a, v + b, v + c);
  }
  gb.roofSnow(startRoof, roof.eave);
}

function addIprLod(gb: Builder, info: PlacedBuilding, tile: [number, number], reduce = false, cuts?: ReadonlyMap<string, WallCut[]>): void {
  const roof = info.iprRoof!;
  if (isOpenCanopy(info.rec)) {
    const st = buildingStyle(info.rec);
    addOpenCanopy(gb, info.rec, roof.eave, tile);
    addIprRoof(gb, roof, tmpC.set(st.facade).multiplyScalar(0.92), tmpR.set(st.roof), COVER[st.covering], ringEdges(info.rec), tile);
    return;
  }
  const st = buildingStyle(info.rec), facade = tmpC.set(st.facade).multiplyScalar(0.92);
  const edges = new IprWallEdges(reduce);
  const rings = [info.rec.p, ...(info.rec.holes ?? [])];
  const eaves = ownEaves(info, (tile[0] + 0.5) * 500, (tile[1] + 0.5) * 500);
  const walls: { a: P3; b: P3; nx: number; nz: number; top: number; cut?: WallCut[] }[] = [];
  for (const [ri, p] of rings.entries()) {
    const s = (ringArea(p) > 0 ? 1 : -1) * (ri ? -1 : 1);
    for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length, ax = p[i], az = p[i + 1], bx = p[j], bz = p[j + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05 || (!ri && roof.internalEdge === i / 2)) continue;
      edges.add(ax, az, bx, bz);
      walls.push({ a: [ax, info.base - 3, az], b: [bx, info.base - 3, bz], nx: s * (bz - az) / len, nz: s * (ax - bx) / len, top: eaves?.[ri][i / 2] ?? roof.eave, cut: cuts?.get(cutKey(ri, i / 2)) });
    }
  }
  const flat = reduce ? flatEaves({ ...roof, near: roof.far, joins: roof.farJoins, risers: roof.farRisers }, edges, true) : null;
  const far = flat ? { ...roof, far: flat.near, farJoins: flat.joins } : roof;
  const levels = eaves && frontLevels(far.farJoins, walls.filter(w => w.top !== roof.eave).map(w => ({ a: [w.a[0], w.a[2]], b: [w.b[0], w.b[2]], top: w.top })), roof.eave);
  const fills = iprFills(far, edges, tile, levels, info.rec.id, !!levels);
  const used = new Set<IprFill>();
  gb.setColor(facade);
  for (const { a, b, nx, nz, top, cut } of walls) {
    const start = gb.v;
    if (cut) {
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const at = (d: number, y: number): number => gb.vert(a[0] + (b[0] - a[0]) * d / len, y, a[2] + (b[2] - a[2]) * d / len, nx, 0, nz, tile[0], tile[1], 0);
      const pieces = splitWall(len, cut, top);
      if (pieces.length === 2 && pieces[0].s1 === pieces[1].s0) {
        // dva navazující kusy = jeden tvar L: šest vrcholů a bez vloženého rohu na okapu, dlaždice se tak vejde do rezervy dávky
        const [l, r] = pieces, y0 = l.from ?? a[1], y1 = r.from ?? a[1];
        const [A, B, C, D, E, F] = [at(l.s0, y0), at(l.s1, y0), at(l.s1, y1), at(r.s1, y1), at(r.s1, top), at(l.s0, top)];
        const out = (b[0] - a[0]) * nz - (b[2] - a[2]) * nx >= 0;
        for (const [p, q, t] of y0 < y1 ? [[A, B, C], [A, C, F], [C, D, E], [C, E, F]] : [[A, B, F], [B, C, D], [B, D, E], [B, E, F]]) out ? gb.tri(p, q, t) : gb.tri(p, t, q);
      } else for (const { s0, s1, from } of pieces) {
        const y = from ?? a[1];
        facingQuad(gb, at(s0, y), at(s1, y), at(s1, top), at(s0, top), nx, 0, nz);
      }
    } else if (!mergeIprWall(gb, a, b, top, nx, nz, tile, fills, used)) wallQuad(gb, a, b, [b[0], top, b[2]], [a[0], top, a[2]], nx, 0, nz, tile);
    // Výplně mají vlastní zákaz oken v extra.z, spojený pás fasády s výplní v něm nese kótu okapu (> 1).
    const row = info.rec.id === LAZANSKY ? LOD_PALACE : clippedIprRow(info.base, top);
    if (row) for (let i = start; i < gb.v; i++) gb.ext[i * 4 + 3] = row;
  }
  addIprRoof(gb, far, facade, tmpR.set(st.roof), COVER[st.covering], edges, tile, undefined, info.rec.id === LAZANSKY || info.rec.id === TUSCAN ? info.rec.id : undefined, false,
    fills.filter(f => !used.has(f)), iprFlatPart(roof, info.rec, st));
  if (info.rec.id === WIEHL) wiehlRoof(gb, info.rec.p, roof.eave, tile);
  if (info.rec.id === SMETANA) smetanaRoof(gb, info.rec.p, roof.eave, tile);
  if (info.rec.id === LAZANSKY) palaceDormers(gb, info.base, tile);
  const lambTop = info.rec.id === KAMENNY_BERANEK ? eaves?.[0][1] : undefined;
  if (lambTop !== undefined) {
    lambAttic(gb, info, lambTop, tile);
    stoneLambFacade(gb, info.rec.p, info.base + 3.85, lambTop, tile);
  }
}

/** Přehled: fasáda a slepá výplň nad ní v jedné rovině tvoří jeden pás bez
 * vodorovného řezu na okapu. Okna nad okapem zakáže shader LOD1 podle kóty
 * v extra.z (viz LOD_EAVE_BIAS). Pás vznikne jen z výplně přes celou hranu
 * obvodu, se stoupajícím horním profilem a se stejně orientovanými
 * trojúhelníky po zápisu do Float32. Jinak zůstane dnešní dělení. */
function mergeIprWall(gb: Builder, a: P3, b: P3, eave: number, nx: number, nz: number, tile: [number, number],
  fills: IprFill[], used: Set<IprFill>): boolean {
  const f = Math.fround, code = f(LOD_EAVE_BIAS + f(eave));
  if (!(code > 2)) return false;
  const same = (p: P3, q: P3) => f(p[0]) === f(q[0]) && f(p[2]) === f(q[2]);
  const fill = fills.find(w => !used.has(w) && w.eave === eave && f(w.nx) === f(nx) && f(w.nz) === f(nz) &&
    (same(w.a, a) && same((w.fan?.top ?? [w.b]).at(-1)!, b) || same(w.a, b) && same((w.fan?.top ?? [w.b]).at(-1)!, a)));
  if (!fill) return false;
  const chain = fill.fan?.top ?? [fill.a, fill.b];
  const top = same(chain[0], a) ? chain : [...chain].reverse();
  // Rovina stěny: u podél hrany od a, y výška, vše až po zápisu do Float32.
  const dx = f(b[0]) - f(a[0]), dz = f(b[2]) - f(a[2]), len = Math.hypot(dx, dz);
  const plane = (p: P3): [number, number] => [((f(p[0]) - f(a[0])) * dx + (f(p[2]) - f(a[2])) * dz) / len, f(p[1])];
  const off = (p: P3) => Math.abs((f(p[0]) - f(a[0])) * dz - (f(p[2]) - f(a[2])) * dx) / len;
  const bottom = f(a[1]);
  const T = top.map(plane), A: [number, number] = [0, bottom], B: [number, number] = [plane(b)[0], bottom];
  const n = T.length - 1;
  const cell = Math.max(Math.abs(a[0]), Math.abs(a[2]), Math.abs(b[0]), Math.abs(b[2])) * 2 ** -23;
  if (top.some(p => off(p) > 4 * cell) || T.some(([, y]) => !(y >= f(eave) && y > bottom))) return false;
  for (let k = 0; k < n; k++) if (!(T[k + 1][0] > T[k][0])) return false;
  // Výplň s oběma konci na okapu má stejný počet trojúhelníků jako pás.
  if (T[0][1] === f(eave) && T[n][1] === f(eave)) return false;
  const area = (p: [number, number], q: [number, number], r: [number, number]) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  // Obvod pasu: A, B a horní profil zprava doleva. Dvojnásobný obsah.
  let whole = 0;
  const ring = [A, B, ...[...T].reverse()];
  for (let k = 0; k < ring.length; k++) {
    const p = ring[k], q = ring[(k + 1) % ring.length];
    whole += p[0] * q[1] - q[0] * p[1];
  }
  // Vějíř zleva k profilu do pivotu, střed A–B–pivot, vějíř zprava.
  const tris = (k: number): [number, number][][] => [
    ...Array.from({ length: k }, (_, j) => [A, T[j + 1], T[j]]),
    [A, B, T[k]],
    ...Array.from({ length: n - k }, (_, j) => [B, T[k + j + 1], T[k + j]]),
  ];
  let pivot = -1;
  for (let k = 0; k <= n && pivot < 0; k++) {
    const list = tris(k), sum = list.reduce((s, t) => s + area(t[0], t[1], t[2]), 0);
    if (list.every(t => area(t[0], t[1], t[2]) > 0) && Math.abs(sum - whole) <= 1e-9 * Math.abs(whole)) pivot = k;
  }
  if (pivot < 0) return false;
  const vert = ([x, y, z]: P3) => gb.vert(x, y, z, nx, 0, nz, tile[0], tile[1], code);
  const ia = vert(a), ib = vert(b), it = top.map(vert);
  facingTri(gb, ia, ib, it[pivot], nx, 0, nz);
  for (let j = 0; j < pivot; j++) facingTri(gb, ia, it[j + 1], it[j], nx, 0, nz);
  for (let j = pivot; j < n; j++) facingTri(gb, ib, it[j + 1], it[j], nx, 0, nz);
  used.add(fill);
  return true;
}

/** U vypuklého čtyřúhelníku vedeme hřeben mezi kratšími protilehlými stranami.
 * U valby končí uvnitř obrysu, u sedla přímo na štítech. Pouze 6 trojúhelníků místo 2.
 */
function blockRidge(p: ArrayLike<number>, inset: number, ccw: boolean): [number, number, number][] | null {
  const edges = Array.from({ length: 4 }, (_, i) => {
    const j = (i + 1) % 4;
    return [p[2*j] - p[2*i], p[2*j+1] - p[2*i+1]];
  });
  const lens = edges.map(([x,z]) => Math.hypot(x,z));
  if (edges.some(([x,z], i) => {
    const [u,v] = edges[(i+1)%4];
    return (x*v-z*u) * (ccw ? 1 : -1) < 0.1;
  })) return null;
  const end = lens[0]+lens[2] <= lens[1]+lens[3] ? 0 : 1;
  const ends = [end,end+2].map(i => [p[2*i]+edges[i][0]/2,p[2*i+1]+edges[i][1]/2]);
  const dx = ends[1][0]-ends[0][0], dz = ends[1][1]-ends[0][1];
  const f = Math.min(0.35, inset / Math.hypot(dx,dz));
  return ends.map(([x,z], j) => [end+j*2,x+dx*f*(1-2*j),z+dz*f*(1-2*j)]);
}

/** Sedlo/valba čtyřboké hmoty pro společný okap LOD0 a LOD1. */
function addBlockRidge(gb: Builder, p: ArrayLike<number>, ridge: NonNullable<ReturnType<typeof blockRidge>>,
  eave: number, top: number, facade: Color, roof: Color, gabled: boolean | 'rear', tile?: [number, number], roofMark = 0, walkable = false): void {
  const sign = ringArea(p) > 0 ? 1 : -1, startRoof = gb.v;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const end = ridge.find(([edge]) => edge === i);
    const a = end ?? ridge.find(([edge]) => (edge + 1) % 4 === i)!;
    const b = end ?? ridge[1 - ridge.indexOf(a)];
    const ax = p[2 * i], az = p[2 * i + 1], bx = p[2 * j], bz = p[2 * j + 1];
    const dx = bx - ax, dz = bz - az, rise = top - eave;
    const nx = sign * dz * rise, nz = -sign * dx * rise;
    const ny = Math.abs(dx * (a[2] - az) - dz * (a[1] - ax));
    const len = Math.hypot(nx, ny, nz), edgeLen = Math.hypot(dx, dz);
    const isGable = !!end && (gabled === true || (gabled === 'rear' && i === 2));
    gb.setColor(isGable ? facade : roof);
    const vert = (x: number, y: number, z: number) => {
      const u = tile?.[0] ?? (isGable ? 0 : ((x - ax) * dx + (z - az) * dz) / edgeLen);
      const v = tile?.[1] ?? (isGable ? 0 : -1 - (y - eave) * len / (edgeLen * rise));
      return gb.vert(x, y, z, nx / len, ny / len, nz / len, u, v, isGable ? 0 : roofMark);
    };
    const u = vert(ax, eave, az), v = vert(bx, eave, bz), w = vert(b[1], top, b[2]);
    facingTri(gb, u, v, w, nx, ny, nz, walkable && !isGable);
    if (!end) facingTri(gb, u, w, vert(a[1], top, a[2]), nx, ny, nz, walkable);
  }
  gb.roofSnow(startRoof, eave);
}

// Trčkovský dům: hrany krytiny, chůze a vzdálený obrys vycházejí ze stejných rovin.
function trckaRoof(gb: Builder, p: Float32Array, base: number, colour: Color, mark: number, tile?: [number, number]) {
  const eave = base + TRCKA_EAVE, start = gb.v;
  gb.setColor(colour);
  const point = (i: number) => i < 20 ? [p[2*i],p[2*i+1],0] : trckaRidges[i-20];
  for (const face of trckaFaces) {
    const [[x,z,h],[a,b,c],[u,v,w]] = face.map(point);
    const [nx,ny,nz] = cross3(u-x,w-h,v-z,a-x,c-h,b-z);
    const slope = Math.hypot(nx,nz);
    const vert = (s: number,t: number,y: number) => gb.vert(s,eave+y,t,nx,ny,nz,
      tile?.[0] ?? (slope ? (s*nz-t*nx)/slope : s), tile?.[1] ?? (slope ? -1-y/slope : t-24), mark);
    const i = vert(x,z,h), j = vert(u,v,w), k = vert(a,b,c);
    gb.tri(i,j,k);
    if (!tile) gb.supportTriangle(i,j,k);
  }
  if (!tile) gb.roofSnow(start,eave);
  for (const cap of [[...p.subarray(30),...p.subarray(0,8)],p.subarray(8,20)]) {
    if (!tile) roofCapPolygon(gb,cap,[],eave,mark,true);
    else {
      const first = gb.v;
      capPolygon(gb,cap,[],eave,mark);
      for (let i = first; i < gb.v; i++) gb.ext.set([tile[0],tile[1],0,0],4*i);
    }
  }
}

// Dvě sedla kolmo na náměstí. Severní končí u dvora, jižní pokračuje k chrámu.
// Styk zadního křídla leží na spojnici rohů 4 a 27 obrysu OSM.
function schoolRoof(gb: Builder, p: Float32Array, base: number, colour: Color, mark: number, tile?: [number, number]) {
  const mx = (p[0]+p[2])/2, mz = (p[1]+p[3])/2, eave = base + SCHOOL_EAVE;
  const last = p.length-2, x = p[0]+(p[last]-p[0])*0.74, z = p[1]+(p[last+1]-p[1])*0.74;
  for (const q of [[mx,mz,p[2],p[3],p[4],p[5],p[6],p[7]], [p[0],p[1],mx,mz,p[8],p[9],x,z]]) {
    // Za zářezy mezi obloučky dobíhá krytina. Hřeben odsazujeme od líce
    // o 1,15 m, aby do mezer nevystupovala trojúhelníková výplň z omítky.
    const ax = (q[0]+q[2])/2, az = (q[1]+q[3])/2, bx = (q[4]+q[6])/2, bz = (q[5]+q[7])/2;
    const inset = 1.15/Math.hypot(bx-ax,bz-az);
    addBlockRidge(gb, q, [[0,ax+(bx-ax)*inset,az+(bz-az)*inset], [2,bx,bz]],
      eave, base+SCHOOL_RIDGE, schoolPlaster, colour, 'rear', tile, mark, !tile);
  }
  gb.setColor(colour);
  for (const cap of [[mx,mz,p[6],p[7],p[8],p[9]], [...p.subarray(8),x,z]]) {
    const start = gb.v;
    if (tile) capPolygon(gb, cap, [], eave, mark);
    else roofCapPolygon(gb, cap, [], eave, mark, true);
    if (tile) for (let i = start; i < gb.v; i++) gb.ext.set([tile[0],tile[1],0,0],4*i);
  }
}

/** Členitý dům se šikmou střechou, na který se v LOD1 nehodí hřeben čtyřúhelníku. */
function lodWinged(b: LodBuilding, st: ReturnType<typeof buildingStyle>): boolean {
  return !isOpenCanopy(b) && b.p.length > 8 && b.h > 6 && st.area >= 200 && (st.roofShape === 'hipped' || st.roofShape === 'gabled') && b.rise !== 0;
}

/** Kolik vrcholů a indexů smí v LOD1 přidat střechy po křídlech, aby je slot dávky pojal i při přepnutí za běhu. */
export function lodWingReserve(list: { b: LodBuilding }[]): { vertices: number; indices: number } {
  let points = 0;
  for (const { b } of list) if (!b.keepRidge && lodWinged(b, buildingStyle(b))) points += b.p.length / 2;
  return { vertices: points * 5, indices: points * 9 };
}

/** domy, jejichž stěna má i v dálce přednost před vyšším sousedem v téže rovině: provozovna nebo přízemí pod částí nad podnoží, které data vzdálené úrovně neznají */
const FRONT_LOD = new Map(Object.entries(sharedWalls.front as Record<string, number>).map(([id, rank]) => [Number(id), rank]));
type LodSeams = ReturnType<typeof restoreIprLodSeams> | undefined;
// Původní plochá silueta ve středním LOD1. Střecha po křídlech by zde
// překryla zářez v půdorysu o více než 0,3 m. Kóta hřebene platí i pro plochý vršek.
const PILOT_LOD_CAPS = new Set([32058248, 32060356, 142321057]);
/** tvar bloku; `seam` a dvory mají jiný obrys než v datech */
// Přehled v lod.bin nahrazuje školu obdélníkem. Pro opření obou sedel
// zachováme šest původních rohů, bez odskoků zadního křídla.
const SCHOOL_BLOCK = new Float32Array([48.9,-1.9,43.1,-19.9,56.5,-26.3,59.5,-17.2,65.5,-19,75.7,-9.8]);

/** Paty těchto domů se i v přehledu měří na obrysu, který skutečně kreslíme. */
export function customLodPlan(id: number): Float32Array | undefined {
  return id === KORUNA ? KORUNA_PLAN : id === BARRACKS ? BARRACKS_PLAN : id === TYN_SCHOOL ? SCHOOL_BLOCK : id === TRCKA ? TRCKA_PLAN : undefined;
}

function lodShape(b: LodBuilding, base: number, pitched: boolean, seams: LodSeams, wings: boolean) {
  if (b.id === BARRACKS) b = { ...b, p: BARRACKS_PLAN };
  if (b.fixedTop && CENTRE_RIDGE_LOD.has(b.id)) wings = true;
  const st = buildingStyle(b), ccw = ringArea(b.p) > 0, courts = seams?.courtyards?.get(b.id);
  // Zachovej původní sedla a valby. Změnu hrany bezpečně unese plochý blok.
  // Na obnovený členitý obrys nepatří hřeben zástupného obdélníku.
  const restoredBox = courts !== undefined || (b.id === KOLOWRAT_WING || b.id === HERZOG_NEIGHBOUR || b.id === TRZISTE_WING ||
    b.id === VACLAVSKE_NEIGHBOUR) && seams?.has(b.id);
  const measured = pitched ? splitRidge(b) : undefined;
  const ridge = !measured && !restoredBox && !isOpenCanopy(b) && pitched && b.p.length === 8 && b.h > 6 && st.area >= 200 && (st.roofShape === 'hipped' || st.roofShape === 'gabled') && b.rise !== 0
    ? blockRidge(b.p, st.roofShape === 'hipped' ? roofInset(b.p, st.area) : 0, ccw) : null;
  const seam = customLodPlan(b.id) ?? (ridge ? undefined : seams?.get(b.id)), p = seam ?? b.p;
  const cornerRoof = surveyedCornerRoof(modernFacadeProfile(b.id)?.code, p, true);
  const complex = pitched && !measured && !ridge && !cornerRoof && !courts && lodWinged(b, st);
  const colloredoLevels = colloredoRoof(b.id);
  // Zaměřený hřeben musí zůstat vidět i v běžném LOD1, kde
  // ostatní střechy po křídlech používá až vyšší kvalita.
  const roof = complex && (wings || colloredoLevels || b.keepRidge && !PILOT_LOD_CAPS.has(b.id))
    ? wingRoof([p], WING_DEPTH, keepRoofEaves(b.id))
    : null;
  const pitch = measured || ridge || cornerRoof || complex ? st.hallRise || pitchedRoofH(b, st.area) : 0;
  const rise = colloredoLevels ? colloredoLevels.ridge - colloredoLevels.eave : b.id === KORUNA ? b.h - KORUNA_EAVE : b.id === TRCKA ? b.h - TRCKA_EAVE : b.id === TYN_SCHOOL ? b.h - SCHOOL_EAVE
    : b.id === KOUNICKY && b.h > 12 ? 4.4 : complex && !roof ? (b.keepRidge ? 0 : pitch / 2) : pitch;
  return { st, ccw, courts, ridge, seam, p, cornerRoof, roof, measured, rise, eave: colloredoLevels?.eave ?? base + b.h - rise };
}

/** domy vynechané a stěny rozdělené ve vzdálené úrovni; vychází z týchž pravidel jako blízká, aby se průčelí při přiblížení nevyměnilo */
export function lodWallPlan<T extends { b: LodBuilding; base: number; tx: number; tz: number }>(around: readonly T[], height?: HeightFn, pitched = false,
  ipr?: ReadonlyMap<number, PlacedBuilding>, seams?: LodSeams, wings = false,
  shape = (b: LodBuilding, base: number) => lodShape(b, base, pitched, seams, wings)): { gone: Set<T>; cutsAt: Map<T, Map<string, WallCut[]>>; plan: WallPlan; items: WallItem[] } {
  const items: WallItem[] = [], from: number[] = [];
  // kvadranty LOD2 a LOD3: stěny se hledají v celé dlaždici, sousední dům může ležet v jiném
  around.forEach((item, k) => {
    const { b, base, tx, tz } = item, near = ipr?.get(b.id);
    if (near) {
      const it = wallItem(near, (tx + 0.5) * 500, (tz + 0.5) * 500);
      if (it) { items.push({ ...it, bottom: near.base - 3, ground: true, shop: undefined, front: FRONT_LOD.get(b.id) }); from.push(k); }
      return;
    }
    if (isCastle(b.id) || isOpenCanopy(b) || b.p.length < 6 || (height && isCityWall(b))) return;
    const { eave, seam, courts } = shape(b, base);
    if (seam || courts) return;
    items.push({ id: b.id, p: b.p, bottom: base - 3, ground: true, top: colloredoRoof(b.id)?.ridge ?? base + b.h, solid: true, shop: undefined, front: FRONT_LOD.get(b.id), eave: () => eave });
    from.push(k);
  });
  const plan = coplanarWalls(items);
  return { gone: new Set([...plan.hidden].map((k) => around[from[k]])), cutsAt: new Map([...plan.cuts].map(([k, c]) => [around[from[k]], c])), plan, items };
}

/**
 * LOD1: zjednodušené bloky (stěny + střecha); `height` = terén pro hradební zdi. Členité domy se šikmou střechou mají
 * s `wings` křídla s vlastními hřebeny, jinak plochý vršek v půli výšky střechy, aby přechod z detailu tolik neposkočil.
 */
export function buildLodGeometry(list: { b: LodBuilding; base: number; tx: number; tz: number }[], height?: HeightFn, pitched = false,
  ipr?: ReadonlyMap<number, PlacedBuilding>, neighbours?: ReadonlyMap<number, LodBuilding['p']>, wings = false, around = list,
  shared?: ReturnType<typeof lodWallPlan<(typeof list)[number]>>): GeoArrays | null {
  const paired = ipr && [...ipr.values()].some(p => p.iprRoof?.internalEdge !== undefined && sharedPanels(p.rec.id));
  const seams = ipr?.size && neighbours
    ? restoreIprLodSeams(list.map(({ b }) => b), neighbours, new Map([...ipr].map(([id, { rec }]) => [id, rec])))
    : undefined;
  const gb = new Builder();
  // Tvar potřebuje rozvrh stěn i vlastní stavba; rozdělení na křídla se nepočítá dvakrát.
  const shapes = new Map<LodBuilding, ReturnType<typeof lodShape>>();
  const shape = (b: LodBuilding, base: number) => {
    let found = shapes.get(b);
    if (!found) shapes.set(b, found = lodShape(b, base, pitched, seams, wings));
    return found;
  };
  const { gone, cutsAt } = shared ?? lodWallPlan(around, height, pitched, ipr, seams, wings, shape);
  for (const item of list) {
    if (gone.has(item)) continue;
    const { b, base, tx, tz } = item, cuts = cutsAt.get(item), replacement = ipr?.get(b.id);
    if (b.id === MORZIN) { morzinPalace(gb, [tx,tz]); continue; }
    if (b.id === CLAM_GALLAS) clamGallasPanes(gb, CLAM_GLASS, MODEL_PANE, [tx, tz]);
    if (isVinohradyTheatre(b.id)) { vinohradyTheatre(gb, b.id, [tx,tz]); continue; }
    if (isFlorencMuseum(b.id)) { florencMuseum(gb, b.id, [tx,tz]); continue; }
    if (isAntonin(b.id)) { antonin(gb, b.id, base, [tx, tz]); continue; }
    if (b.id === BURGRAVE) { burgrave(gb, b.p, base, [tx,tz]); continue; }
    if (isPetrinChurch(b.id)) { petrinChurch(gb, b.id, base, [tx, tz]); continue; }
    if (strakaDome(b)) { strakaRoof(gb, b, base, base + b.h, [tx, tz]); continue; }
    if (b.id === STRAKA && b.p.length > 20) strakaChimneys(gb, base + b.h, [tx, tz]);
    if (tollhousePart(b.id)) { drawTollhouse(gb,b.id,[tx,tz]); continue; }
    if (b.id === LETNA_CHATEAU) { letnaChateau(gb, base, [tx, tz]); continue; }
    if (b.id === BURGRAVE_WALL) { burgraveWall(gb, b.p, base, base + b.h, [tx,tz]); continue; }
    if (b.id === PRACHARNA) { pracharna(gb, base, [tx,tz]); continue; }
    if (replacement) {
      const start = gb.v, first = gb.i;
      addIprLod(gb, replacement, [tx, tz], paired, cuts);
      if (paired || b.id === NERUDOVA_COURT || b.id === KAMENNY_BERANEK) gb.indexLod(start, first);
      continue;
    }
    if (isCastle(b.id)) {
      addCastle(gb, b, [tx, tz]);
      continue;
    }
    // Střecha bez stěn má i zdálky jen desku, stejným počtem trojúhelníků jako plný blok.
    const canopy = isOpenCanopy(b);
    const coarse = b.p;
    if (coarse.length < 6) continue;
    if (height && isCityWall(b)) {
      gb.setColor(tmpC.set(buildingStyle(b).facade).multiplyScalar(0.92));
      addCityWall(gb, coarse, b.h, height, WALL_STEP_LOD, [tx, tz]);
      continue;
    }
    const top = colloredoRoof(b.id)?.ridge ?? base + b.h;
    const y0 = canopy ? top - canopySlab(coarse) : base - 3, blind = Number(canopy);
    const { st, ccw, courts, ridge, seam, p, cornerRoof, roof, measured, rise, eave } = shape(b, base), n = p.length / 2;
    const peer = hasSplitWings(b.id) && b.fixedTop ? around.find(other => other !== item && other.b.id === b.id && other.b.fixedTop) : undefined;
    const peerTop = peer ? peer.base + peer.b.h : undefined;
    gb.setColor(b.id === KORUNA ? korunaStone : b.id === TRCKA ? trckaPlaster : b.id === TYN_SCHOOL ? schoolPlaster : canopy ? canopyColor(b) : tmpC.set(st.facade).multiplyScalar(0.92));
    for (let j = 0; j <= (courts?.length ?? 0); j++) {
      const ring = j ? courts![j - 1] : p;
      const outward = j ? ringArea(ring) < 0 : seam ? ringArea(p) > 0 : ccw;
      const count = ring.length / 2;
      for (let i = 0; i < count; i++) {
        const ax = ring[i * 2], az = ring[i * 2 + 1], bx = ring[((i + 1) % count) * 2], bz = ring[((i + 1) % count) * 2 + 1];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.05) continue;
        const joined = !j && peerTop !== undefined && splitWingEdge(b.id, ax, az, bx, bz);
        if (joined && peerTop >= eave) continue;
        const solid = joined || !j && (squareEdge(b.id, i) || (b.id === TYN_SCHOOL && i < 2) || (b.id === TRCKA && (i === 11 || i === 13))) ? 1 : blind;
        let nx = (bz - az) / len, nz = -(bx - ax) / len;
        if (!outward) { nx = -nx; nz = -nz; }
        const cut = j || joined ? undefined : cuts?.get(cutKey(0, i));
        for (const { s0, s1, from } of cut ? splitWall(len, cut, eave) : [{ s0: 0, s1: len, from: joined ? peerTop : undefined }]) {
          const x0 = s0 ? ax + (bx - ax) * s0 / len : ax, z0 = s0 ? az + (bz - az) * s0 / len : az, x1 = s1 < len ? ax + (bx - ax) * s1 / len : bx, z1 = s1 < len ? az + (bz - az) * s1 / len : bz;
          const a = gb.vert(x0, from ?? y0, z0, nx, 0, nz, tx, tz, solid);
          const bb = gb.vert(x1, from ?? y0, z1, nx, 0, nz, tx, tz, solid);
          const c = gb.vert(x1, eave, z1, nx, 0, nz, tx, tz, solid);
          const d = gb.vert(x0, eave, z0, nx, 0, nz, tx, tz, solid);
          if (outward) { gb.tri(a, c, bb); gb.tri(a, d, c); } else { gb.tri(a, bb, c); gb.tri(a, c, d); }
        }
      }
    }
    if (b.id === KORUNA) { korunaRoof(gb, base, [tx,tz]); continue; }
    if (b.id === KOUNICKY && b.h > 12) kounickyFacade(gb, b.p, eave, base + 1.3, [tx, tz]);
    if (b.id === SMETANA) smetanaRoof(gb, p, eave, [tx, tz]);
    if (b.id === BARRACKS || b.id === JOSEPH) squareFront(gb, b.id, p, base, eave, [tx,tz]);
    if (b.id === TRCKA) {
      trckaFront(gb, base, TRCKA_PLAN, ARCADE_WALL, [tx, tz]);
      trckaRoof(gb, TRCKA_PLAN, base, tmpR.set(st.roof), 0, [tx, tz]);
      continue;
    }
    if (b.id === TYN_SCHOOL) {
      schoolFront(gb, base, SCHOOL_BLOCK, ARCADE_WALL, [tx, tz]);
      schoolRoof(gb, SCHOOL_BLOCK, base, tmpR.set(st.roof), 0, [tx, tz]);
      continue;
    }
    if (cornerRoof) emitSurveyedRoof(gb, cornerRoof, eave, st.facade, [tx, tz]);
    if (roof && rise > 0) {
      const startRoof = gb.v;
      gb.setColor(tmpR.set(st.roof));
      addWings(gb, roof, eave, rise, 0, false, [tx, tz]);
      gb.roofSnow(startRoof, eave);
      continue;
    }
    if (ridge) {
      addBlockRidge(gb, p, ridge, eave, top, tmpC.set(st.facade).multiplyScalar(0.92), tmpR.set(st.roof), st.roofShape === 'gabled', [tx, tz]);
      continue;
    }
    if (measured) {
      const startRoof = gb.v;
      gb.setColor(tmpR.set(st.roof));
      addSplitRidge(gb, measured, eave, top, 0, false, [tx, tz]);
      gb.roofSnow(startRoof, eave);
      continue;
    }
    // plochá střecha v barvě krytiny (z dálky čitelné červené střechy Starého Města)
    gb.setColor(tmpR.set(st.roof));
    const s = n - 2;
    const first = gb.v;
    for (let i = 0; i < n; i++) gb.vert(p[i * 2], eave, p[i * 2 + 1], 0, 1, 0, tx, tz, 0);
    // konvexní/mírně konkávní obrys (max. 8 bodů): ořezávání uší přes ShapeUtils jen když je potřeba
    if (n <= 4 && !seam) {
      for (let i = 1; i <= s; i++) ccw ? gb.tri(first, first + i + 1, first + i) : gb.tri(first, first + i, first + i + 1);
    } else {
      const pts: Vector2[] = [];
      for (let i = 0; i < n; i++) pts.push(new Vector2(p[i * 2], p[i * 2 + 1]));
      let tris: number[][];
      const holes = courts?.map(r => Array.from({ length: r.length / 2 }, (_, i) =>
        new Vector2(r[2 * i], r[2 * i + 1]))) ?? [];
      try { tris = triangulateBuildingShape(pts, holes); } catch { continue; }
      for (const hole of holes) for (const point of hole) {
        pts.push(point);
        gb.vert(point.x, eave, point.y, 0, 1, 0, tx, tz, 0);
      }
      for (const t of tris) {
        const A = pts[t[0]], B = pts[t[1]], C = pts[t[2]];
        const cross = (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x);
        if (cross > 0) gb.tri(first + t[0], first + t[2], first + t[1]);
        else gb.tri(first + t[0], first + t[1], first + t[2]);
      }
    }
  }
  return gb.finish();
}

/**
 * Vzdálené bloky rozdělí do kvadrantů stejně jako LOD0. Každý celý dům patří
 * do kvadrantu podle středu obálky, takže se geometrie nemění ani neřeže přes
 * stěny. Menší obálky v BatchedMesh pak mohou bezpečněji vyřadit kus dlaždice
 * za kamerou. Pořadí je [x0z0, x1z0, x0z1, x1z1].
 */
export function buildLodQuadrants<T extends { b: LodBuilding; base: number; tx: number; tz: number }>(
  list: T[], midX: number, midZ: number,
): (GeoArrays | null)[] {
  const quads: T[][] = [[], [], [], []];
  for (const item of list) {
    const p = item.b.p;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i + 1 < p.length; i += 2) {
      x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]);
      z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]);
    }
    if (x0 === Infinity) { x0 = x1 = midX; z0 = z1 = midZ; }
    const q = Number((x0 + x1) / 2 >= midX) + 2 * Number((z0 + z1) / 2 >= midZ);
    quads[q].push(item);
  }
  // rozvrh stěn závisí jen na celém seznamu: spočítá se jednou pro všechny kvadranty
  const plan = lodWallPlan(list);
  return quads.map(q => q.length ? buildLodGeometry(q, undefined, false, undefined, undefined, false, list, plan) : null);
}

/** LOD2 (≥ 120 m²) a LOD3 (≥ 400 m²): minimální plocha obrysu budovy, která se ještě kreslí */
export const LOD_MIN_AREA = [0, 0, 120, 400];
/** Střechy bez stěn zůstávají v LOD2 od téhle plochy (m²). */
const CANOPY_LOD_AREA = 30;
/** o kolik m² (a zároveň o 60 %) smí opsaný obdélník přesahovat půdorys; stejně v tools/build-world.mjs */
const LOD_RECT_EXTRA = 2500;

/**
 * Nejmenší opsaný obdélník obrysu (směry hran obrysu; pro max. 8 bodů stačí hrubá síla). Vrací 4 body
 * se stejnou orientací jako vstup.
 */
export function minAreaRect(p: ArrayLike<number>): number[] {
  const n = p.length / 2;
  let best: number[] | null = null, bestA = Infinity;
  for (let e = 0; e < n; e++) {
    const ax = p[e * 2], az = p[e * 2 + 1], bx = p[((e + 1) % n) * 2], bz = p[((e + 1) % n) * 2 + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-6) continue;
    const ux = (bx - ax) / len, uz = (bz - az) / len, vx = -uz, vz = ux;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const u = p[i * 2] * ux + p[i * 2 + 1] * uz, v = p[i * 2] * vx + p[i * 2 + 1] * vz;
      if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
    }
    const a = (u1 - u0) * (v1 - v0);
    if (a < bestA) {
      bestA = a;
      const pt = (u: number, v: number) => [u * ux + v * vx, u * uz + v * vz];
      best = [...pt(u0, v0), ...pt(u1, v0), ...pt(u1, v1), ...pt(u0, v1)];
    }
  }
  if (!best) return Array.from(p);
  // stejná orientace jako vstupní obrys
  if ((ringArea(best) > 0) !== (ringArea(p) > 0)) best = [best[0], best[1], best[6], best[7], best[4], best[5], best[2], best[3]];
  return best;
}

/**
 * budovy pro LOD2/LOD3: bez malých (plocha obrysu pod `minArea`) a bez hradebních zdí (z opsaného obdélníku 1,8 m široké
 * lomené zdi by byl blok přes celý svah), obrysy s víc než 4 body → opsaný obdélník
 */
export function simplifyLodList<T extends { b: LodBuilding }>(list: T[], minArea: number, keepCanopies = false): T[] {
  const out: T[] = [];
  for (const it of list) {
    const p = it.b.p;
    // Zachovat i za prahem plošného filtru báně akademie a siluetu sv. Vavřince.
    if (isVinohradyTheatre(it.b.id) || isFlorencMuseum(it.b.id) || isAntonin(it.b.id) || strakaDome(it.b) || it.b.id === PETRIN_CHURCH) { out.push(it); continue; }
    // Obdélník místo křídla by zasáhl do druhé části. Zachovat i malé dvorní části.
    if (it.b.fixedTop && hasLowerWing(it.b.id)) { out.push(it); continue; }
    // Tenké desky musejí zůstat čitelné i v LOD2, nejen velká společná střecha. Přístřešek zastávky už tam vidět není.
    if (keepCanopies && Math.abs(ringArea(p)) >= CANOPY_LOD_AREA && isOpenCanopy(it.b)) { out.push(it); continue; }
    if (it.b.id === LETNA_CHATEAU || tollhousePart(it.b.id)) { out.push(it); continue; }
    if (isCityWall(it.b) || p.length < 6 || Math.abs(ringArea(p)) < minArea) continue;
    // U zkoseného nároží by opsaný obdélník schoval čelo za novou stěnu.
    const rect = p.length > 8 && modernFacadeProfile(it.b.id)?.code !== CORNER_CODE.seifertova ? minAreaRect(p) : null;
    const area = Math.abs(ringArea(p)), extra = rect ? Math.abs(ringArea(rect)) - area : 0;
    // velká členitá budova (Pražský hrad, Veletržní palác) si nechá obrys, obdélník by jí půdorys nafoukl
    out.push(rect && !(extra > LOD_RECT_EXTRA && extra > area * 0.6) ? { ...it, b: { ...it.b, p: new Float32Array(rect) } } : it);
  }
  return out;
}

/** Odsazení ringu dovnitř o d (miter), vrací null když se zdegeneruje. */
function insetRing(p: ArrayLike<number>, d: number): number[] | null {
  const n = p.length / 2;
  const sign = ringArea(p) > 0 ? 1 : -1; // CCW (v x,z) → kladná plocha
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const ax = p[((i - 1 + n) % n) * 2], az = p[((i - 1 + n) % n) * 2 + 1];
    const bx = p[i * 2], bz = p[i * 2 + 1];
    const cx = p[((i + 1) % n) * 2], cz = p[((i + 1) % n) * 2 + 1];
    let e1x = bx - ax, e1z = bz - az; const l1 = Math.hypot(e1x, e1z) || 1; e1x /= l1; e1z /= l1;
    let e2x = cx - bx, e2z = cz - bz; const l2 = Math.hypot(e2x, e2z) || 1; e2x /= l2; e2z /= l2;
    // vnitřní normála (pro kladnou plochu je vnitřek vlevo: (-z, x))
    const n1x = -e1z * sign, n1z = e1x * sign, n2x = -e2z * sign, n2z = e2x * sign;
    let mx = n1x + n2x, mz = n1z + n2z;
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-3) { mx = n1x; mz = n1z; } else { mx /= ml; mz /= ml; }
    const cos = mx * n1x + mz * n1z;
    const k = d / Math.max(cos, 0.35);
    out.push(bx + mx * k, bz + mz * k);
  }
  const a0 = ringArea(p), a1 = ringArea(out);
  if (Math.sign(a0) !== Math.sign(a1) || Math.abs(a1) < Math.abs(a0) * 0.15) return null;
  return out;
}

/**
 * Posunuté obrysy střechy jsou použitelné: žádná hrana se při posunu neotočila (zkolabovaný výběžek) a posunuté
 * obrysy (vnější i dvorů) se nekříží samy se sebou ani navzájem.
 */
export function insetValid(orig: ArrayLike<number>[], inner: number[][]): boolean {
  const segs: number[][] = [];
  for (let ri = 0; ri < orig.length; ri++) {
    const p = orig[ri], q = inner[ri], n = p.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ox = p[j * 2] - p[i * 2], oz = p[j * 2 + 1] - p[i * 2 + 1];
      const ix = q[j * 2] - q[i * 2], iz = q[j * 2 + 1] - q[i * 2 + 1];
      if (ox * ix + oz * iz < 0) return false;
      segs.push([q[i * 2], q[i * 2 + 1], q[j * 2], q[j * 2 + 1], ri, i, n]);
    }
  }
  // posunutý dvůr musí ležet uvnitř posunutého vnějšího obrysu (jinak ho obepíná, aniž by se hrany křížily)
  for (let ri = 1; ri < inner.length; ri++) if (!pointInRing(inner[ri][0], inner[ri][1], inner[0])) return false;
  for (let a = 0; a < segs.length; a++) {
    const A = segs[a];
    for (let b = a + 1; b < segs.length; b++) {
      const B = segs[b];
      // sousední hrany téhož obrysu sdílejí vrchol
      if (A[4] === B[4] && (Math.abs(A[5] - B[5]) === 1 || Math.abs(A[5] - B[5]) === A[6] - 1)) continue;
      if (segCross(A[0], A[1], A[2], A[3], B[0], B[1], B[2], B[3])) return false;
    }
  }
  return true;
}

function segCross(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): boolean {
  const d1 = (dx - cx) * (az - cz) - (dz - cz) * (ax - cx), d2 = (dx - cx) * (bz - cz) - (dz - cz) * (bx - cx);
  const d3 = (bx - ax) * (cz - az) - (bz - az) * (cx - ax), d4 = (bx - ax) * (dz - az) - (bz - az) * (dx - ax);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0)) && d1 !== 0 && d2 !== 0 && d3 !== 0 && d4 !== 0;
}

function cross3(ax: number, ay: number, az: number, bx: number, by: number, bz: number): [number, number, number] {
  const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

/** Prosklená kopule nad bubnem: tatáž mříž jako na stěně pokračuje po oblouku až k vrcholu. */
function addGlassDome(gb: Builder, p: ArrayLike<number>, y0: number, y1: number, base: number): void {
  const n = p.length / 2, sg = ringArea(p) > 0 ? 1 : -1, len = perimeter(p), w = packProfileRun(len, GLASS_DOME_FACADE), rows = 5;
  let cx = 0, cz = 0;
  for (let i = 0; i < n; i++) { cx += p[i * 2] / n; cz += p[i * 2 + 1] / n; }
  const at = (i: number, k: number, u: number): number => {
    const a = k / rows * Math.PI / 2, x = p[(i % n) * 2] - cx, z = p[(i % n) * 2 + 1] - cz, r = Math.hypot(x, z), h = y1 - y0;
    const nx = Math.cos(a) * h * x / r, ny = Math.sin(a) * r, nz = Math.cos(a) * h * z / r, l = Math.hypot(nx, ny, nz);
    return gb.vert(cx + x * Math.cos(a), y0 + h * Math.sin(a), cz + z * Math.cos(a), nx / l, ny / l, nz / l, u, y0 - base + a * (h + r) / 2, w, packFacade(y1 - base, 0));
  };
  let u = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, l = Math.hypot(p[j * 2] - p[i * 2], p[j * 2 + 1] - p[i * 2 + 1]);
    for (let k = 0; k < rows; k++) {
      const a = at(i, k, u), b = at(j, k, u + l), c = at(j, k + 1, u + l), d = at(i, k + 1, u);
      if (sg > 0) { gb.tri(a, c, b); if (k < rows - 1) gb.tri(a, d, c); } else { gb.tri(a, b, c); if (k < rows - 1) gb.tri(a, c, d); }
    }
    u += l;
  }
}

/** Jehlancová střecha: trojúhelníky od hran k těžišti. */
function apexRoof(gb: Builder, p: ArrayLike<number>, y0: number, y1: number, mark: number, walkable = false): void {
  let cx = 0, cz = 0;
  const n = p.length / 2;
  for (let i = 0; i < n; i++) { cx += p[i * 2]; cz += p[i * 2 + 1]; }
  cx /= n; cz /= n;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1];
    let [nx, ny, nz] = cross3(bx - ax, 0, bz - az, cx - ax, y1 - y0, cz - az);
    const up = ny >= 0;
    if (!up) { nx = -nx; ny = -ny; nz = -nz; }
    const len = Math.hypot(bx - ax, bz - az) || 1;
    const u = ((cx - ax) * (bx - ax) + (cz - az) * (bz - az)) / len;
    const v = -1 - (y1 - y0) / Math.max(0.01, Math.hypot(nx, nz));
    const a = gb.vert(ax, y0, az, nx, ny, nz, 0, -1, mark);
    const b = gb.vert(bx, y0, bz, nx, ny, nz, len, -1, mark);
    const c = gb.vert(cx, y1, cz, nx, ny, nz, u, v, mark);
    // pořadí vrcholů tak, aby přední strana mířila ven/nahoru: (a, b, c) má přední stranu ve směru (b − a) × (c − a)
    if (up) { gb.tri(a, b, c); if (walkable) gb.supportTriangle(a, b, c); }
    else { gb.tri(a, c, b); if (walkable) gb.supportTriangle(a, c, b); }
  }
}

function perimeter(p: ArrayLike<number>): number {
  let L = 0;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    L += Math.hypot(p[j] - p[i], p[j + 1] - p[i + 1]);
  }
  return L || 1;
}

/** střecha po křídlech: všechny roviny mají sklon `rise` na `wings.depth` metrů; `tile` = blok LOD1 */
function addWings(gb: Builder, wings: WingRoof, eave: number, rise: number, mark: number, walkable = false, tile?: [number, number]): void {
  const slope = rise / wings.depth, run = Math.hypot(1, slope);
  const vert = (x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number) =>
    gb.vert(x, y, z, nx, ny, nz, tile?.[0] ?? u, tile?.[1] ?? v, mark);
  const emit = (at: number[], tris: number[][]) => {
    for (const [a, b, c] of tris) {
      gb.tri(at[a], at[c], at[b]);
      if (walkable) gb.supportTriangle(at[a], at[c], at[b]);
    }
  };
  for (const { eave: [ax, az, bx, bz], points, tris } of wings.faces) {
    const len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
    // spád dovnitř je (-uz, ux), normála míří ven a nahoru
    const nx = uz * slope / run, nz = -ux * slope / run;
    emit(points.map(([x, z, d]) => vert(x, eave + d * slope, z, nx, 1 / run, nz, (x - ax) * ux + (z - az) * uz, -1 - d * run)), tris);
  }
  const first = gb.i;
  for (const { points, tris } of wings.ledges) {
    const below = Math.max(...points.map(q => q[1])) + 1; // záporné v = krytina
    emit(points.map(([x, z]) => vert(x, eave, z, 0, 1, 0, x, z - below)), tris);
  }
  // proužky jsou vodorovné, z ulice se proto nekreslí stejně jako ploché vršky
  if (!tile && gb.i > first) gb.caps.push({ start: first, end: gb.i, y: eave });
  for (const [outer, ...courts] of wings.cap) {
    if (!tile) { roofCapPolygon(gb, outer, courts, eave + rise, mark, walkable); continue; }
    const rings = [outer, ...courts].map(toV2), at = rings.flat().map(q => vert(q.x, eave + rise, q.y, 0, 1, 0, 0, 0));
    emit(at, triangulateBuildingShape(rings[0], rings.slice(1)).map(t => upward(t, rings.flat())));
  }
}

/** trojúhelník s kladnou plochou v rovině x, z */
function upward([a, b, c]: number[], p: Vector2[]): number[] {
  return (p[b].x - p[a].x) * (p[c].y - p[a].y) - (p[b].y - p[a].y) * (p[c].x - p[a].x) < 0 ? [a, c, b] : [a, b, c];
}

function addSplitRidge(gb: Builder, panels: NonNullable<ReturnType<typeof splitRidge>>, eave: number, top: number, mark: number,
  walkable: boolean, tile?: [number, number]): void {
  for (const { p, first } of panels) {
    const contour = toV2(p);
    for (const tri of triangulateBuildingShape(contour, [])) {
      const [a, b, c] = upward(tri, contour).reverse().map(i => {
        const { x, y: z } = contour[i];
        return [x, i === first || i === first + 1 ? top : eave, z];
      });
      const [nx, ny, nz] = cross3(b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]);
      if (ny <= 1e-6) continue;
      const slope = Math.hypot(nx, nz) || 1;
      const [i, j, k] = [a, b, c].map(([x, y, z]) => gb.vert(x, y, z, nx, ny, nz,
        tile?.[0] ?? ((x - a[0]) * nz - (z - a[2]) * nx) / slope, tile?.[1] ?? (-1 - (y - eave) / slope), mark));
      gb.tri(i, j, k);
      if (walkable) gb.supportTriangle(i, j, k);
    }
  }
}

function slopeRing(gb: Builder, outer: ArrayLike<number>, inner: number[], y0: number, y1: number, isOuter: boolean, mark: number, walkable = false): void {
  const n = outer.length / 2;
  const ccw = ringArea(outer) > 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = outer[i * 2], az = outer[i * 2 + 1], bx = outer[j * 2], bz = outer[j * 2 + 1];
    const cx = inner[j * 2], cz = inner[j * 2 + 1], dx = inner[i * 2], dz = inner[i * 2 + 1];
    let [nx, ny, nz] = cross3(bx - ax, 0, bz - az, dx - ax, y1 - y0, dz - az);
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const len = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / len, uz = (bz - az) / len;
    // aFac.z = krytina: metry podél okapu a po spádu (záporné v odlišuje stěny).
    const v = -1 - (y1 - y0) / Math.max(0.01, Math.hypot(nx, nz));
    const a = gb.vert(ax, y0, az, nx, ny, nz, 0, -1, mark);
    const b = gb.vert(bx, y0, bz, nx, ny, nz, len, -1, mark);
    const c = gb.vert(cx, y1, cz, nx, ny, nz, (cx - ax) * ux + (cz - az) * uz, v, mark);
    const d = gb.vert(dx, y1, dz, nx, ny, nz, (dx - ax) * ux + (dz - az) * uz, v, mark);
    // pohled shora: CCW v (x,z) znamená CW při pohledu shora (osa z na jih) → otočíme podle orientace
    const flip = ccw === isOuter;
    if (flip) {
      gb.tri(a, c, b); gb.tri(a, d, c);
      if (walkable) { gb.supportTriangle(a, c, b); gb.supportTriangle(a, d, c); }
    } else {
      gb.tri(a, b, c); gb.tri(a, c, d);
      if (walkable) { gb.supportTriangle(a, b, c); gb.supportTriangle(a, c, d); }
    }
  }
}

function capPolygon(gb: Builder, outer: ArrayLike<number>, holes: ArrayLike<number>[], y: number, mark: number, underside = false, walkable = false): void {
  const contour = toV2(outer);
  const hs = holes.map(toV2);
  let tris: number[][];
  try {
    tris = triangulateBuildingShape(contour, hs);
  } catch {
    return;
  }
  const all = [...contour, ...hs.flat()];
  const base: number[] = [];
  const z1 = all.reduce((z, v) => Math.max(z, v.y), -Infinity) + 1;
  for (const v of all) base.push(gb.vert(v.x, y, v.y, 0, underside ? -1 : 1, 0, v.x, v.y - z1, mark));
  for (const t of tris) {
    const a = all[t[0]], b = all[t[1]], c = all[t[2]];
    // chceme normálu nahoru: v (x,z) s osou z na jih je CCW shora = záporná plocha
    const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if ((cross > 0) !== underside) {
      gb.tri(base[t[0]], base[t[2]], base[t[1]]);
      if (walkable) gb.supportTriangle(base[t[0]], base[t[2]], base[t[1]]);
    } else {
      gb.tri(base[t[0]], base[t[1]], base[t[2]]);
      if (walkable) gb.supportTriangle(base[t[0]], base[t[1]], base[t[2]]);
    }
  }
}

function roofCapPolygon(gb: Builder, outer: ArrayLike<number>, holes: ArrayLike<number>[], y: number, mark: number, walkable = false): void {
  // Evidujeme jen horní plochy střech LOD0, nikdy detaily na konci indexu ani LOD1–3.
  const start = gb.i;
  capPolygon(gb, outer, holes, y, mark, false, walkable);
  if (gb.i > start) gb.caps.push({ start, end: gb.i, y });
}

function toV2(p: ArrayLike<number>): Vector2[] {
  const out: Vector2[] = [];
  for (let i = 0; i < p.length; i += 2) out.push(new Vector2(p[i], p[i + 1]));
  return out;
}

// Společný řez může začít na libovolném rohu a postupovat proti
// pořadí stěn OSM. Konce ztotožníme stejně jako v IprWallEdges.
export function wingFronts(roof: IprRoof, p: ArrayLike<number>, eave: number, rows = 2) {
  type Join = IprRoof['joins'][number];
  const key = (x: number, z: number) => Math.fround(x) + ',' + Math.fround(z);
  const corners = new Map<string, number>();
  for (let i = 0; i < p.length; i += 2) corners.set(key(p[i], p[i + 1]), i / 2);
  const walls = new Map<number, number>(), levels = new Map<Join, number>();
  const spans = new Map<number, Join[]>();
  if (corners.size !== p.length / 2 || !roof.joins.length) return;
  let row: Join[] = [], end = roof.joins[roof.joins.length - 1].b;
  for (const j of roof.joins) {
    if (key(end[0], end[2]) !== key(j.a[0], j.a[2])) return;
    end = j.b;
    row.push(j);
    const i = corners.get(key(j.b[0], j.b[2]));
    if (i === undefined) continue;
    const a = row[0].a, start = corners.get(key(a[0], a[2]));
    if (start === undefined || ((i + 1) % corners.size !== start && (start + 1) % corners.size !== i)) return;
    const index = (i + 1) % corners.size === start ? i : start;
    if (spans.has(index)) return;
    spans.set(index, row);
    row = [];
  }
  if (row.length || spans.size !== corners.size) return;
  for (const [i, parts] of spans) {
    const top = Math.min(...parts.flatMap(j => [j.a[1], j.b[1]]));
    if (Math.fround(top) > Math.fround(eave)) walls.set(i, top);
  }
  const top = Math.min(...walls.values());
  if (!Number.isFinite(top) || top - eave < rows * FLOOR_H) return;
  for (const i of walls.keys()) {
    walls.set(i, top);
    for (const j of spans.get(i)!) levels.set(j, top);
  }
  return { walls, levels };
}
