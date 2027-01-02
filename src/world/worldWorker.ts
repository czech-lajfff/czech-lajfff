import { tileCacheMode } from '../data/dataPath';
import { theatreTop } from './vinohradyPlan';
import { florencTop } from './florencMuseumPlan';
import { josephAnnex } from './republicSquare';
import { tollhouseOverview } from './tollhousePlan';
import { BURGRAVE, BURGRAVE_RIDGE } from './vysehradBurgrave';
import { PRACHARNA, POWDER_RIDGE } from './pracharna';
import { WIEHL } from './wiehl';
import { LAZANSKY } from './lazanskyPalace';
import { SMETANA } from './smetanaMuseum';
import { footDatum, roofDatum } from './terminalFacade';
import { wallRuns } from './facade';
import { buildRoofIndex, roofGrid } from './roofIndex';
import { shopFrontOpenings, shopFrontsForRing } from './shopFrontPlan';
import SHOP_HOURS from '../data/shopHours.json';
import { addShopRooms, frontRooms, roomShops, type RoomShop } from './shopRooms';
import { placeHouseNumbers } from './houseNumberLayout';
import { hasSplitWings } from './roofWings';
import { packDrawnDoors } from './doorFronts';
import { shopSigns, type ShopSign } from './shopSignLayout';
// Web Worker světa: stahuje a dekóduje binární dlaždice, staví geometrii budov (LOD0 i LOD1), generuje
// stromy a maluje textury země. Hlavní vlákno dostává jen typovaná pole (transferable) a ImageBitmapy.
import { fitMalovankaBuilding } from '../roads/ringPortals';
import { fitKnownBuildings } from './knownBuildings';
import { layoutFarLamps } from '../city/farLamps';
import { decodeTile, decodeBase, decodeLod, encodeLod, decodeOverview, tileFile, tileKey, unpackWorld } from '../data/worldCodec.mjs';
import { alignKrizikovaSlots } from '../data/krizikovaParking.mjs';
import { filterParkingTracks, filterParkingTrees, filterParkingWater, parkingNeighbourKeys, shoreRings } from '../vehicles/parkingObstacles';
import { filterParkingStops, StopZones } from '../vehicles/stopParking';
import catalogParts from '../data/iprCatalogParts.json';
import { sharedParts, fitSharedRoof } from './iprSharedRoof';
import { type IprFace, buildingIprLoader, iprDigest, isIprBuildingTile, isSelectedIprBuilding } from '../data/ipr3d';
import type { BaseData, BuildingRec, RailRec, TerrainData, TileData, LodData, WorldManifest } from '../data/types';
import { edgeTileKeys, TrackAxes } from '../roads/walkGauge';
import { curveTracks } from '../roads/trackCurve';
import { tramTileKeys } from '../transit/tramClearance';
import { FurniturePlacer } from '../city/furniturePlacer';
import { sampleHeight, WaterMask } from './heightfield';
import { treeInUjezdCut } from './ujezdCut';
import { CANAL_DEPTH, canalOf, groundBefore, groundBeforeFit, houseSampler, inCanal, type Canal } from './canal';
import { isOpenCanopy, setCanopyHeights } from './openCanopy';
import { stationHeight } from './prubeznaStation';
import { markCanopies } from './canopyMarks';
import { facadeLevels, profiledEdges } from './iprFacadeLevels';
import { markHouseParts } from './orielParts';
import { isCastle } from './castle/castleMesh';
import { frontageRoadGap, canopyEave, customLodPlan, facadeRoofHeight, lodWingReserve, keepIprLedge, josefovCornice, KLAROV_CORNICE, TRZISTE_CORNICE, rytirskaCornice, buildingGrid, buildTileQuadrants, markFreeEdges, markShopEdges, markGableEdges, seatParts, markArcades, buildLodGeometry, buildLodQuadrants, packWalkableRoofFaces, simplifyLodList, LOD_MIN_AREA, type PlacedBuilding } from './buildingGeometry';
import { isArcade, isBuildingPassage, isMainPointWalk } from './passageRoad';
import { passagePlanner } from './passagePlan';
import { arcadeCrossesBuilding, fitBuildingArcades, packArcades } from './arcades';
import { isCityWall } from './cityWalls';
import { isChurchBuilding, isHiddenBuilding } from './landmarkRules';
import { ringArea } from '../core/util';
import { BUS_SPOT, CrowdPlaces, roadCrowdWeight, TRAM_SPOT, type CrowdSpot, SHOP_FRONTAGE_WEIGHT } from '../city/crowdPlaces';
import { inHistoricCore } from '../city/historicCore';
import { paintGround, type Rect } from './groundPaint';
import { fenceFiles, gardenFiles, gardenOverview, gardenTreeFiles } from './gardens';
import { packGreenCells } from './greenCells';
import { GroundMaterialMask } from './groundMaterialMask';
import { waterNearHouses } from './floodWalls';
import { groundWaterSampler, type GroundWaterSampler } from './groundWater';
import { GardenRepaint, gardenPatches, PATCH_PX, type FarGround } from './overviewGardens';
import { openSky, paintMask, writeAlpha, type ShadeBuilding } from './groundShade';
import { markGreenPaths, markWooded } from './woodland';
import { farWoodsMessage, plantFar } from './farWoods';
import { plantTile, treesAshore } from './planting';
import { plantingHeight } from './streetLevels';
import { geoTransfer, iprLodReserve, type ToWorker, type FromWorker, type GroundTex, type TileExtras } from './workerProtocol';
import { fitIprRoof, fitRidgeRoofs, iprCollisionTop, iprSurveyTop } from './iprRoof';
import { iprLodAdditions, lodBuildingIds } from './iprLodAdditions';
import { MARKET_STEP, validMarket, JOSEFOV_STEP, JOSEFOV_BLOCK, NERUDOVA_COURT, courtFootprints, validCourts } from './iprLodGroups';
import { collectIprLodNeighbours, DORFLER, HERZOG, KOLOWRAT, VACLAVSKE } from './iprLodSeams';
import { IprTileCache, loadIprSurvey, retryIprNow, waitForIpr } from './iprTileCache';
import { applyRoofHeights, roofFoot, type RoofHeights } from './roofHeights';
import type { RoofColour } from '../data/roofColoursFile.mjs';
import { lodRoofs, lodSwapReserve, lodWings, nearRoofs, tileDistance, type RoofDetail } from './roofDetail';
// --- silnice (agent D): index grafu roads.bin a geometrie silnic po dlaždicích ---
import { fetchRoads, isTemporaryRoadError } from '../roads/roadTimeout';
import { retryDelay } from './tileRetry';
import { prepareCech } from './historicBridgeLayout';
import { clearPlatforms, fitTileRoads, isEdgeRail, RoadIndex } from '../roads/workerRoads';
import { addLawns, addLawnTrees } from './lawns';
import { roadGeoTransfer } from '../roads/roadGeometry';
let cech: ReturnType<typeof prepareCech>;
let roadIndex: RoadIndex | null = null;
let tramStops: CrowdSpot[] = [], busStops: CrowdSpot[] = [];
let stopZones: StopZones | null = null;
let tramTiles = new Set<string>();
/** koleje sousedních dlaždic u načtených dlaždic (loadEdgeRails) */
const edgeRails = new Map<string, RailRec[]>();
const railCache = new Map<string, Promise<RailRec[]>>();
let roadAttempt: Promise<RoadIndex | null> = Promise.resolve(null);
let roadInFlight = false;
let roadFails = 0;
let roadTimer: ReturnType<typeof setTimeout> | undefined;
let roadEpoch = 0;
let roadAbort: AbortController | undefined;
let roadActivity = 0;
// --- konec bloku silnic ---

let dataUrl = '';
let manifest: WorldManifest;
let terrain: TerrainData;
let base: BaseData;
let passagesAt: ReturnType<typeof passagePlanner>;
let water: WaterMask;
let groundWater: GroundWaterSampler;
let parkingShores: ReturnType<typeof shoreRings>;
const tiles = new Map<string, TileData>();
const parkingTreeCache = new Map<string, Promise<Float32Array>>();
let worldTileKeys = new Set<string>();

/** Read only neighbours near a tile edge, independent of world streaming order. */
async function neighbourTrees(t: TileData): Promise<Float32Array[]> {
  const wanted = parkingNeighbourKeys(t.cars ?? new Float32Array(), t.tx, t.tz, manifest.tileSize).filter(key => worldTileKeys.has(key));
  return Promise.all(wanted.map(key => {
    const loaded = tiles.get(key);
    if (loaded) return Promise.resolve(loaded.trees);
    let pending = parkingTreeCache.get(key);
    if (!pending) {
      const [tx, tz] = key.split(',').map(Number);
      pending = fetchBuf(`${dataUrl}world/${tileFile(tx, tz)}`, tileCacheMode(dataUrl))
        .then(unpackWorld)
        .then(bytes => decodeTile(bytes).trees)
        .catch(() => { parkingTreeCache.delete(key); return new Float32Array(); });
      parkingTreeCache.set(key, pending);
      // Bound the tree-only cache; entries are independent of decoded geometry.
      if (parkingTreeCache.size > 128) parkingTreeCache.delete(parkingTreeCache.keys().next().value!);
    }
    return pending;
  }));
}
let furniture: FurniturePlacer | null = null;
async function tileRails(key: string): Promise<RailRec[]> {
  const loaded = tiles.get(key), [tx, tz] = key.split(',').map(Number);
  if (loaded) return loaded.rails;
  // Kopie bodů: `p` je pohled do společného pole souřadnic dlaždice a mezipaměť kolejí by ho držela celé.
  return curveTracks(decodeTile(await unpackWorld(await fetchBuf(`${dataUrl}world/${tileFile(tx, tz)}`, tileCacheMode(dataUrl)))).rails)
    .map((r) => ({ ...r, p: r.p.slice() }));
}

const dropped = new Set<string>();
const incompatibleIpr = new Set<string>();
let ipr: IprTileCache<Map<number, PlacedBuilding>>;
/** Zaměřené plochy dlaždice bez usazení (`buildingIprLoader` s otiskem podkladu OSM). */
let iprFaces: (tx: number, tz: number) => Promise<Map<number, IprFace[]> | null>;
/** Koleje sousedů, do kterých přesahují silnice dlaždice: nezávisle na pořadí načítání, jen z dlaždic s tramvají. */
async function loadEdgeRails(t: TileData): Promise<void> {
  const wanted = edgeTileKeys(t.roads, t.tx, t.tz, manifest.tileSize).filter((key) => tramTiles.has(key) && worldTileKeys.has(key));
  if (!wanted.length) return;
  const lists = await Promise.all(wanted.map((key) => {
    let pending = railCache.get(key);
    if (!pending) {
      pending = tileRails(key).catch(() => { railCache.delete(key); return []; });
      railCache.set(key, pending);
      if (railCache.size > 128) railCache.delete(railCache.keys().next().value!);
    }
    return pending;
  }));
  const own = tileKey(t.tx, t.tz);
  if (!dropped.has(own)) edgeRails.set(own, lists.flat().filter(isEdgeRail));
}

const iprSources = new Map<string, { sha: string | null; buildings: BuildingRec[]; neighbours: ReturnType<typeof collectIprLodNeighbours> }>();
const iprReads = new Map<string, { result: Promise<{ bytes: ArrayBuffer; data: TileData; compatible: boolean }>; bytes: number }>();
// Jen samostatné bajty dosud nenahrazených bloků, ne dekódované město ani jeho společný buffer.
const farIpr = new Map<string, Uint8Array>();
const pendingIpr = new Map<string, { done: Promise<void>; finish: (ok: boolean) => void }>();
let shopCrowdPlaces = new CrowdPlaces([]);

// Detail střech (#886, world/roofDetail.ts). Do první zprávy platí vysoký detail (stav před volbou).
let roofLevel: RoofDetail = 'high';
/** poloha ohniska (hráč, vozidlo) z hlavního vlákna */
let roofPos: { x: number; z: number } | undefined;
/** Kreslí LOD0 načtené dlaždice střechy IPR? Jen dlaždice s mapou střech. */
const nearIpr = new Map<string, boolean>();
/** Kreslí LOD1 dlaždice střechy IPR? Jen dlaždice, jejichž LOD1 postavil tento worker. */
const lodIpr = new Map<string, boolean>();
/** Má LOD1 dlaždice u členitých domů střechy po křídlech? Dlaždice, jejichž LOD1 postavil tento worker. */
const lodWinged = new Map<string, boolean>();
/** LOD1 dlaždic pro přestavbu bloku po změně detailu (bajty bez společného bufferu). */
const lodSources = new Map<string, Uint8Array>();
/** Výměna podle detailu selhala: nezkoušet ji znovu do dalšího načtení. */
const roofStuck = new Set<string>();
/** Po změně úrovně posoudit znovu bez hystereze. */
const roofRecheck = new Set<string>();
/** Nejvýš tolik výměn podle detailu najednou: každá kopíruje blok do dávky na hlavním vlákně. */
const ROOF_SWAPS = 2;
let roofSwaps = 0;
let roofDirty = false;

const roofDist = (tx: number, tz: number) =>
  roofPos ? tileDistance(tx, tz, manifest.tileSize, roofPos.x, roofPos.z) : Infinity;
const wantNear = (tx: number, tz: number, current = false) => nearRoofs(roofLevel, roofDist(tx, tz), current);
const wantLod = () => lodRoofs(roofLevel);
/**
 * Usazení střech IPR je drahé (hlavní část startu na telefonu): nízký detail ho vyžádá jen dlaždicím,
 * které je budou kreslit; společná střecha potřebuje obě poloviny.
 */
const wantFit = (tx: number, tz: number) => !roofPos || wantNear(tx, tz) || wantLod() || !!memberOf(tx, tz);
/** dlaždice, jejichž usazení nízký detail vynechal (jiné se po zvýšení detailu nevyžadují) */
const skippedFit = new Set<string>();
/** střechy IPR pro LOD0 podle detailu (undefined = náhradní geometrie z OSM) */
const nearRoofMap = <T>(tx: number, tz: number, roofs: T | undefined, current?: boolean) =>
  roofs && wantNear(tx, tz, current) ? roofs : undefined;
/** střechy IPR pro LOD1 podle detailu */
const lodRoofMap = <T>(roofs: T | undefined) => roofs && wantLod() ? roofs : undefined;

const post = (m: FromWorker, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);
const height = (x: number, z: number) => sampleHeight(terrain, x, z);
let stationFloor: ReturnType<typeof stationHeight> | undefined;
/** terén před zvednutím břehů Čertovky: podle něj mají střechy své kóty */
let heightBefore = height;
/** terén před zemními nájezdy mostů: pata domu vedle náspu je nižší z obou, ať neodskočí ani neuvisí */
let footBefore = height;
/** podle něj mají domy střechy: před nájezdy i před zvednutím břehů */
let houseGround = height;
let canal: Canal | null = null;
/** dno před domy: v korytě Čertovky, jinde terén */
const bedAt = (x: number, z: number): number => canal && inCanal(canal, x, z) ? (groundWater.waterLevelAt(x, z) ?? 0) - CANAL_DEPTH : height(x, z);

// Kóty střech IPR (#1419) stahuje hlavní vlákno; bez nich se nesmí dekódovat žádná dlaždice ani LOD, jinak by
// se výška domu mezi úrovněmi lišila.
let roofHeights: RoofHeights | null = null;
let roofHeightsReady: Promise<void> = Promise.resolve();
let roofHeightsDone = () => {};
function setRoofHeights(heights: RoofHeights | null | 'wait'): void {
  roofHeights = heights === 'wait' ? null : heights;
  if (heights === 'wait') roofHeightsReady = new Promise(resolve => { roofHeightsDone = resolve; });
  else roofHeightsDone();
}
/** kóty IPR a výšky střech bez stěn do budov hned po dekódování (dlaždice i LOD) */
function withRoofHeights<T extends { id: number; h: number; p: ArrayLike<number>; fixedTop?: true; rise?: number; roofColour?: RoofColour }>(buildings: T[]): T[] {
  applyRoofHeights(buildings, roofHeights, terrain.waterLevelAsl, houseGround);
  setCanopyHeights(buildings);
  for (const b of buildings) if (josephAnnex(b)) b.h = 10.5;
  return buildings;
}

/** Uložená dlaždice LOD1: formát nenese změřený okap ani barvu střechy, doplní se znovu z kót. */
function storedLod(bytes: Uint8Array): LodData['tiles'][number] {
  const tile = decodeLod(bytes).tiles[0];
  withRoofHeights(tile.buildings);
  return tile;
}

function postTileRoads(tile: TileData, index: RoadIndex): void {
  const roads = index.build(tile, terrain, cech?.deckAt, edgeRails.get(tileKey(tile.tx, tile.tz)), undefined, base.bridgeRails);
  post({ t: 'roads', tx: tile.tx, tz: tile.tz, roads }, roadGeoTransfer(roads));
}

/** Po obnovení roads.bin doplní pásy všem už načteným dlaždicím (hlavní vlákno je předá RoadMeshes). */
function recoverLoadedRoads(index: RoadIndex): void {
  for (const [key, tile] of tiles) {
    if (dropped.has(key)) continue;
    postTileRoads(tile, index);
  }
}

function scheduleRoadsRetry(): void {
  if (roadTimer !== undefined || roadIndex) return;
  const timer = setTimeout(() => {
    roadTimer = undefined;
    void startRoadsLoad();
  }, retryDelay(++roadFails));
  (timer as unknown as { unref?: () => void }).unref?.();
  roadTimer = timer;
}

function startRoadsLoad(): Promise<RoadIndex | null> {
  if (roadIndex) return Promise.resolve(roadIndex);
  if (roadInFlight) return roadAttempt;
  if (roadTimer !== undefined) { clearTimeout(roadTimer); roadTimer = undefined; }
  const epoch = roadEpoch;
  roadInFlight = true;
  const abort = roadAbort = new AbortController();
  roadActivity = performance.now();
  let attempt!: Promise<RoadIndex | null>;
  attempt = fetchRoads(`${dataUrl}roads.bin`, () => { roadActivity = performance.now(); }, abort.signal).then((buf) => {
    const index = RoadIndex.decode(buf);
    index.tramStops = tramStops;
    index.busStops = busStops;
    index.stopZones = stopZones;
    if (epoch !== roadEpoch) return null;
    roadIndex = index;
    roadFails = 0;
    recoverLoadedRoads(index);
    return index;
  }).catch((error) => {
    if (epoch === roadEpoch && isTemporaryRoadError(error)) scheduleRoadsRetry();
    return null;
  }).finally(() => {
    if (roadAttempt === attempt) roadInFlight = false;
  });
  roadAttempt = attempt;
  return attempt;
}

/** Pokus, který před chvílí začal nebo dostal data, další zpráva o síti nezahodí ani nezdvojí. */
const ROADS_FRESH_MS = 5_000;

/** Okamžitý pokus po návratu sítě (zpráva z hlavního vlákna nebo online ve workeru). */
function retryRoadsNow(): void {
  if (roadIndex) return;
  if (roadTimer !== undefined) { clearTimeout(roadTimer); roadTimer = undefined; }
  roadFails = 0;
  if (roadInFlight) {
    // `resume`, `online` z hlavního vlákna a vlastní `online` workeru přicházejí hned po sobě.
    if (performance.now() - roadActivity < ROADS_FRESH_MS) return;
    // Starý visící pokus už není potřeba: stahování zrušit, pozdní výsledek zahodí epoch.
    roadAbort?.abort();
    roadEpoch++;
    roadInFlight = false;
    roadAttempt = Promise.resolve(null);
  }
  void startRoadsLoad();
}

async function fetchBuf(url: string, cache?: RequestCache): Promise<ArrayBuffer> {
  let err: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000), cache });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      return await res.arrayBuffer();
    } catch (e) {
      err = e;
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  throw err;
}

/** Dům se střechou z IPR. Hmoty Hradu ji mají v registru také, ale kreslí se celé podle castle/, zblízka, zdálky i v kolizích. */
const usesIprRoof = (file: string, id: number): boolean => isSelectedIprBuilding(file, id) && !isCastle(id);

/** [base, top] budov: base = nejnižší terén pod obrysem, top = vztažná pata + výška */
function placeBuildings(t: TileData): { infos: Float32Array; placed: PlacedBuilding[]; signs: ShopSign[]; occupied: ReturnType<typeof buildingGrid>['inOther'] } {
  const infos = new Float32Array(t.buildings.length * 2);
  const placed: PlacedBuilding[] = [];
  // zeď přesahuje dlaždici, ve které je uložená: průchody z celého města jako v kolizi
  const throughways = base.passages.filter((r) => !isArcade(r)), passages = throughways.map((r) => r.p);
  const waterAt = waterNearHouses(base.water, groundWater.waterLevelAt, t.tx * manifest.tileSize, t.tz * manifest.tileSize, manifest.tileSize);
  t.buildings.forEach((rec, i) => {
    const levels = buildingLevels(rec.p, rec.id);
    infos[i * 2] = levels.base;
    const top = rec.id === PRACHARNA ? POWDER_RIDGE : rec.id === BURGRAVE ? BURGRAVE_RIDGE : florencTop(rec.id) ?? theatreTop(rec.id,rec.p) ?? levels.max + rec.h;
    infos[i * 2 + 1] = top;
    placed.push({ rec, streetHeight: height, waterAt: waterAt(rec.p), bedAt, base: levels.base, top, ...(isCityWall(rec) ? { wall: { height, passages } } : {}) });
  });
  const shopRoads = t.roads.map((road) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < road.p.length; i += 2) {
      x0 = Math.min(x0, road.p[i]); x1 = Math.max(x1, road.p[i]);
      z0 = Math.min(z0, road.p[i + 1]); z1 = Math.max(z1, road.p[i + 1]);
    }
    const weight = roadCrowdWeight(road.name, inHistoricCore((x0 + x1) * 0.5, (z0 + z1) * 0.5), road.p, shopCrowdPlaces);
    return { ...road, crowded: weight >= SHOP_FRONTAGE_WEIGHT };
  });
  // Za střechou bez stěn je průčelí domu volné, mobiliář a tabulky se jí ale dál vyhýbají.
  const grid = buildingGrid(placed), walls = buildingGrid(placed, b => isOpenCanopy(b.rec));
  markShopEdges(placed, t.pois, passages, shopRoads, walls);
  markCanopies(t, placed, walls.inOther, throughways, t.tx === 11 && t.tz === 5 ? stationFloor : undefined);
  markGableEdges(placed, t.roads, walls);
  seatParts(placed);
  markHouseParts(placed, (b) => isChurchBuilding(b) || isHiddenBuilding(b) || isCastle(b.id) || isCityWall(b));
  markFreeEdges(placed, walls);
  const streets = t.roads.filter(r => r.name && !r.bridge && !r.tunnel && r.t !== 'service');
  for (const b of placed) if (b.freeEdges?.size) {
    b.streetFront = edge => Number.isFinite(frontageRoadGap(b, edge, streets, placed, walls.boxes, true));
  }
  markArcades(placed, t.roads);
  for (const b of placed) fitBuildingArcades(b);
  const arcadeRoads = base.passages.filter(isArcade);
  // Krytá veřejná pasáž pod Main Pointem, DAM architekti: https://www.archiweb.cz/b/main-point-karlin
  // Schodiště 106901429 a jeho spojka 410250746 leží uvnitř téhož průchodu.
  // Osy včetně schodů musí patřit do jednoho výřezu, jinak je zeď výřezu přetne.
  const mainPoint = t.tx === 3 && t.tz === -2
    ? passagePlanner(t.roads.filter(isMainPointWalk), height, true)
    : undefined;
  for (const b of placed) {
    // Dům s podloubím necháme: stěny tunelu by přehradily chodbu (Petřín 74163 a 85570).
    if (b.wall || b.arcades || b.rec.minH || b.rec.h < 4.2 || isChurchBuilding(b.rec) || isHiddenBuilding(b.rec)) continue;
    const crossing = arcadeRoads.filter((r) => arcadeCrossesBuilding(b.rec, r));
    const planner = b.rec.id === 817200047 && mainPoint
      ? mainPoint
      : crossing.length ? passagePlanner([...base.passages.filter(isBuildingPassage), ...crossing], height) : passagesAt;
    b.passage = planner([b.rec.p, ...(b.rec.holes ?? [])]);
  }
  return { infos, placed, signs: shopSigns(placed, grid.inOther, t.pois), occupied: grid.inOther };
}

function buildingLevels(p: ArrayLike<number>, id = 0): { base: number; max: number } {
  let base = Infinity;
  for (let k = 0; k < p.length; k += 2) base = Math.min(base, height(p[k], p[k + 1]), footBefore(p[k], p[k + 1]));
  return { base: footDatum(id, base), max: roofDatum(id, base, roofFoot(id, p, houseGround, roofHeights)) };
}

/** Sdílené jen za čtení. Pro IPR dál stačí otisk a obrysy vybraných budov. */
function readIprTile(file: string, reuse = false): Promise<{ bytes: ArrayBuffer; data: TileData; compatible: boolean }> {
  const cached = iprReads.get(file);
  if (cached) return cached.result;
  const url = `${dataUrl}world/${file}`, previous = iprSources.get(file);
  const entry = {
    bytes: 0,
    result: fetchBuf(url, reuse ? tileCacheMode(dataUrl) : undefined).then(async rawBytes => {
      let bytes = (await unpackWorld(rawBytes)).buffer;
      entry.bytes = bytes.byteLength;
      let sha = await iprDigest(bytes);
      // U schválené dlaždice může jít o odpověď z dřívějšího načtení. Jiný otisk znovu načteme ze sítě.
      if (reuse && previous && sha !== previous.sha) {
        entry.bytes = 0;
        bytes = (await unpackWorld(await fetchBuf(url, 'reload'))).buffer;
        entry.bytes = bytes.byteLength;
        sha = await iprDigest(bytes);
      }
      await roofHeightsReady;
      const data = decodeTile(bytes);
      withRoofHeights(data.buildings);
      if (!previous) {
        // Dekodér používá společné pole souřadnic pro celou dlaždici. Do cache patří jen samostatné obrysy.
        const member = memberOf(data.tx, data.tz);
        const buildings = data.buildings.filter(b => isSelectedIprBuilding(file, b.id) ||
            (member && (b.id >>> 0) === (member.id >>> 0)))
          .map(b => ({ ...b, p: b.p.slice(), holes: b.holes?.map(ring => ring.slice()) }));
        iprSources.set(file, { sha, buildings, neighbours: collectIprLodNeighbours(data.buildings, buildings) });
      }
      return { bytes, data, compatible: !previous || sha === previous.sha };
    }).finally(() => iprReads.delete(file)),
  };
  iprReads.set(file, entry);
  return entry.result;
}

// Počkáme na obě nezávislé dávky. Kvůli společné střeše neotevíráme
// další katalog ani při startu, ani při přiblížení k jediné dlaždici.
const sharedLod = new Map<string, Uint8Array>();
let sharedFaces: IprFace[] | undefined;
let sharedActive = false;
const memberOf = (tx: number, tz: number) => sharedParts.find(p => p.tx === tx && p.tz === tz);

function updateSharedRoof(): void {
  if (!sharedFaces || sharedLod.size !== 2) return;
  const sides = sharedParts.map(({ tx, tz, id }) => {
    const key = tileKey(tx, tz);
    const roofs = ipr.get(tx, tz);
    const recs = iprSources.get(tileFile(tx, tz))?.buildings.filter(b => (b.id >>> 0) === (id >>> 0));
    if (pendingIpr.has(key) || !roofs?.size || recs?.length !== 1 || recs[0].id !== id) return;
    const lt = storedLod(sharedLod.get(key)!), rec = recs[0];
    const { base, max } = buildingLevels(rec.p, rec.id);
    return { key, tx, tz, rec, base, top: max + rec.h, lt, overview: lt.buildings, roofs };
  });
  const [a, b] = sides;
  if (!a || !b) return;
  const enable = !incompatibleIpr.has(a.key) && !incompatibleIpr.has(b.key);
  if (sharedActive === enable) return;
  const pair = enable ? fitSharedRoof([a, b], sharedFaces) : [];
  if (!pair) return;
  const wings = lodWings(roofLevel);
  const changes = [a, b].map(({ key, tx, tz, rec, lt, roofs }, i) => {
    const next = new Map(roofs);
    if (enable) next.set(rec.id, pair[i]);
    else next.delete(rec.id);
    const lodMap = lodRoofMap(next);
    const lod = iprLodGeometry(lt, lodBuildings(lt), lodMap);
    if (!lod) throw new Error('Neúplný přehled společné střechy.');
    const tile = tiles.get(key);
    const nearMap = tile ? nearRoofMap(tx, tz, next, nearIpr.get(key)) : undefined;
    const near = tile ? nearGeometry(tx, tz, tile.pois, placeBuildings(tile).placed, nearMap) : undefined;
    return { key, tx, tz, lod, near, nearOn: !!nearMap?.size, lodOn: !!lodMap?.size };
  });

  // Jeden požadavek a jediné potvrzení pro oba klíče. Do potvrzení
  // zůstává původní volba v cache, nové LOD0 počkají na výsledek.
  let resolve!: () => void;
  const done = new Promise<void>(r => { resolve = r; });
  const finish = (ok: boolean) => {
    for (const [i, side] of [a, b].entries()) {
      if (ok && enable) side.roofs.set(side.rec.id, pair[i]);
      else side.roofs.delete(side.rec.id);
      pendingIpr.delete(side.key);
      if (ok) {
        lodIpr.set(side.key, changes[i].lodOn);
        lodWinged.set(side.key, wings);
        if (changes[i].near) nearIpr.set(side.key, changes[i].nearOn);
      }
    }
    sharedActive = ok && enable;
    if (!ok) sharedFaces = undefined;
    resolve();
  };
  const update = (c: typeof changes[number]) => ({ tx: c.tx, tz: c.tz, lod: c.lod, near: c.near });
  post({ t: 'iprUpgrade', ...update(changes[0]), mate: update(changes[1]) },
    changes.flatMap(c => [...geoTransfer(c.near ?? null), ...geoTransfer(c.lod)]));
  for (const key of [a.key, b.key]) pendingIpr.set(key, { done, finish: (ok) => { finish(ok); afterRoofSwap(); } });
}

// Detail může předběhnout přehled. Sdílíme jeho jediné načtení,
// po sestavení LOD už stačí jen původní obvody obou skupin bez společného bufferu.
let overviewLoad: Promise<LodData> | undefined;
let courtOutlines: ReturnType<typeof courtFootprints> | undefined;
/** ID celého lod.bin: doplnění LOD1 jen pro budovy, které v něm chybějí */
let lodIds: Set<number> | undefined;
function readOverview() {
  return overviewLoad ??= fetchBuf(`${dataUrl}world/lod.bin`).then(unpackWorld).then(async bytes => {
    await roofHeightsReady;
    const lod = decodeLod(bytes);
    // Jediné místo i pro další bloky LOD: sharedLod, farIpr a lodSources se kódují z těchto dat.
    for (const tile of lod.tiles) withRoofHeights(tile.buildings);
    for (const t of lod.tiles) fitKnownBuildings(t.buildings); // vzdálený blok má stejnou výšku jako blízký dům
    lodIds = lodBuildingIds(lod);
    courtOutlines = lod.tiles.filter(t => ((t.tx === -3 || t.tx === -1) && t.tz === -1) || (t.tx === -3 && t.tz === 0))
      .flatMap(tile => courtFootprints(tile.buildings.filter(b => !isHiddenBuilding(b))));
    return lod;
  }).catch(error => {
    // Po farError musí další pokus načíst přehled znovu.
    overviewLoad = undefined;
    throw error;
  });
}

function setupIpr(terrainSha: string | null): void {
  overviewLoad = undefined;
  courtOutlines = undefined;
  lodIds = undefined;
  const load = buildingIprLoader(dataUrl, terrain.waterLevelAsl, terrainSha);
  iprFaces = (tx, tz) => load(tx, tz, async () => {
    const file = tileFile(tx, tz);
    if (!iprSources.has(file)) await readIprTile(file);
    return iprSources.get(file)!.sha;
  });
  ipr = new IprTileCache(async (tx, tz) => {
    const file = tileFile(tx, tz);
    const selected = await iprFaces(tx, tz);
    if (!selected) return null;
    const result = new Map<number, PlacedBuilding>();
    const records = iprSources.get(file)!.buildings;
    const ridge = fitRidgeRoofs(records, selected, rec => buildingLevels(rec.p).base);
    for (const rec of records) {
      const faces = selected.get(rec.id);
      if (!faces || isCastle(rec.id)) continue;
      if (rec.id === NERUDOVA_COURT || rec.id === JOSEFOV_BLOCK || rec.id === JOSEFOV_STEP || rec.id === MARKET_STEP) {
        if (!courtOutlines) {
          // Bez obrysů vynecháme jen skupinu dvorů, ostatní střechy jsou nezávislé.
          try { await readOverview(); } catch { continue; }
        }
        if (rec.id !== MARKET_STEP && !validCourts(courtOutlines ?? [], iprSources.get(file)!.neighbours, rec)) continue;
      }
      if (rec.id === sharedParts[0].id) { sharedFaces = faces; continue; }
      const { base, max } = buildingLevels(rec.p, rec.id);
      const iprRoof = ridge?.get(rec.id) ?? fitIprRoof(rec, faces, base);
      if (!iprRoof) continue;
      const top = max + rec.h, cornices = profiledEdges.get(rec.id);
      // Tentýž test pro první načtení i pozdější výměnu obou LOD.
      if (cornices && !facadeLevels(iprRoof, [rec.p, ...(rec.holes ?? [])], base,
          top - facadeRoofHeight(rec), height, false, cornices, rec.id)) continue;
      result.set(rec.id, { rec, base, top, iprRoof });
    }
    // Teprve po osazení ověříme i oba starší vlastníky, nezávisle na pořadí.
    if (result.has(MARKET_STEP) && !validMarket(courtOutlines ?? [], iprSources.get(file)!.neighbours, result)) {
      result.delete(MARKET_STEP);
    }
    if (ridge && [...ridge.keys()].some(id => !result.has(id))) {
      for (const id of ridge.keys()) result.delete(id);
    }
    // Oddělené obvody čp. 230/231, každý s vlastní krytinou. Při výpadku
    // protější strany by nad původní střechou vystoupil celý štít.
    if (result.has(28701198) !== result.has(28701201)) {
      result.delete(28701198);
      result.delete(28701201);
    }
    return result.size ? result : null;
  }, (tx, tz, roofs) => {
    refreshIprGeometry(tx, tz, roofs);
    if (memberOf(tx, tz)) updateSharedRoof();
  }, (tx, tz) => farIpr.delete(tileKey(tx, tz)));
}

const tileShops = (tx: number, tz: number, pois: TileData['pois']): RoomShop[] => roomShops(pois, (SHOP_HOURS as Record<string, string>)[tileKey(tx, tz)]);

function nearGeometry(tx: number, tz: number, pois: TileData['pois'], placed: PlacedBuilding[], roofs?: Map<number, PlacedBuilding>) {
  // Bez mapy (detail střech, nekompatibilní podklad) náhradní geometrie z OSM.
  for (const b of placed) b.iprRoof = roofs?.get(b.rec.id)?.iprRoof;
  const T = manifest.tileSize;
  const quadrants = buildTileQuadrants(placed, isHiddenBuilding, (tx + 0.5) * T, (tz + 0.5) * T, terrain);
  const shops = tileShops(tx, tz, pois);
  for (const q of quadrants) if (q) addShopRooms(q, shops);
  return quadrants;
}

function refreshIprGeometry(tx: number, tz: number, roofs: Map<number, PlacedBuilding>): void {
  const key = tileKey(tx, tz), tile = tiles.get(key), bytes = farIpr.get(key);
  farIpr.delete(key);
  if (tile && incompatibleIpr.has(key)) throw new Error(`Dlaždice ${key}: podklad pro obnovu IPR se změnil.`);
  // Nižší detail nechá LOD1 bez střech IPR (přestavbu při přepnutí obstará syncRoofDetail).
  const far = bytes && wantLod() ? storedLod(bytes) : undefined;
  const lod = far ? iprLodGeometry(far, lodBuildings(far), roofs) ?? undefined : undefined;
  if (far && !lod) throw new Error(`Dlaždice ${key}: chybí náhradní LOD1.`);
  const wings = lodWings(roofLevel);
  const drawn = nearIpr.get(key), nearOn = !!tile && wantNear(tx, tz, drawn);
  // LOD0 s náhradní geometrií nová mapa nemění, jen dosavadní střechy IPR nahradí touto geometrií.
  const near = tile && (nearOn || drawn) ? nearGeometry(tx, tz, tile.pois, placeBuildings(tile).placed, nearOn ? roofs : undefined) : undefined;
  // Pozdní mapa pro vzdálenou dlaždici: při přiblížení LOD0 vymění syncRoofDetail.
  if (tile && !near && !pendingIpr.has(key)) nearIpr.set(key, false);
  if (!near && !lod) return;
  post({ t: 'iprUpgrade', tx, tz, near, lod }, [...geoTransfer(near ?? null), ...geoTransfer(lod ?? null)]);

  // Při rychlém návratu nesmí nová LOD0 předběhnout výměnu ve scéně.
  // Když se výměna nezdaří, další načtení použijí původní geometrii.
  let resolve!: () => void;
  const done = new Promise<void>(r => { resolve = r; });
  pendingIpr.set(key, { done, finish(ok) {
    if (!ok) roofs.clear();
    else {
      if (near && tiles.has(key)) nearIpr.set(key, nearOn && roofs.size > 0);
      if (lod) { lodIpr.set(key, roofs.size > 0); lodWinged.set(key, wings); }
    }
    pendingIpr.delete(key);
    resolve();
    if (ok && memberOf(tx, tz)) updateSharedRoof();
    afterRoofSwap();
  } });
}

/**
 * Detail střech (#886) za běhu: dlaždice, jejichž LOD0 nebo LOD1 neodpovídá
 * nastavení a poloze hráče, dostanou novou geometrii stejnou výměnou jako
 * pozdní IPR (iprUpgrade). Mapy střech ani kolize se nemění.
 */
function syncRoofDetail(): void {
  if (!ipr || !manifest) return;
  requestSkippedRoofs();
  for (const key of new Set([...nearIpr.keys(), ...lodWinged.keys()])) {
    if (roofStuck.has(key)) { roofRecheck.delete(key); continue; }
    if (pendingIpr.has(key) || roofSwaps >= ROOF_SWAPS) { roofDirty = true; continue; }
    const [tx, tz] = key.split(',').map(Number), roofs = ipr.get(tx, tz), any = !!roofs?.size;
    const tile = tiles.get(key), curNear = nearIpr.get(key), curLod = lodIpr.get(key);
    const fresh = roofRecheck.delete(key);
    const wantN = tile && curNear !== undefined ? any && wantNear(tx, tz, !fresh && curNear) : curNear;
    const bytes = lodSources.get(key);
    const wantL = bytes && curLod !== undefined ? any && wantLod() : curLod;
    const wings = lodWings(roofLevel), wingSwap = !!bytes && lodWinged.get(key) !== wings;
    if (wantN === curNear && wantL === curLod && !wingSwap) continue;
    const near = tile && wantN !== curNear ? nearGeometry(tx, tz, tile.pois, placeBuildings(tile).placed, wantN ? roofs : undefined) : undefined;
    const lt = bytes && (wantL !== curLod || wingSwap) ? storedLod(bytes) : undefined;
    const lod = lt ? iprLodGeometry(lt, lodBuildings(lt), wantL ? roofs : undefined) ?? undefined : undefined;
    if (!near && !lod) continue;
    post({ t: 'iprUpgrade', tx, tz, near, lod }, [...geoTransfer(near ?? null), ...geoTransfer(lod ?? null)]);
    roofSwaps++;
    let resolve!: () => void;
    const done = new Promise<void>(r => { resolve = r; });
    pendingIpr.set(key, { done, finish(ok) {
      if (!ok) roofStuck.add(key);
      else {
        // Dlaždici mohl mezitím hlavní vlákno uvolnit (drop): stav LOD0 už nepatří nikomu.
        if (near && tiles.has(key)) nearIpr.set(key, !!wantN);
        if (lod) { lodWinged.set(key, wings); if (curLod !== undefined) lodIpr.set(key, !!wantL); }
      }
      roofSwaps--;
      pendingIpr.delete(key);
      resolve();
      afterRoofSwap();
    } });
  }
}

/** Usazení vynechané nízkým detailem dopočítat po přiblížení nebo zvýšení detailu; dorazí jako pozdní IPR. */
function requestSkippedRoofs(): void {
  for (const key of skippedFit) {
    const [tx, tz] = key.split(',').map(Number);
    if (!(wantLod() || (tiles.has(key) && wantNear(tx, tz)))) continue;
    skippedFit.delete(key);
    if (!ipr.hasRequested(tx, tz) && !incompatibleIpr.has(key)) void ipr.request(tx, tz);
  }
}

/** Výměna skončila: doběhnout dlaždice, které na ni čekaly. */
function afterRoofSwap(): void {
  if (!roofDirty) return;
  roofDirty = false;
  syncRoofDetail();
}

/** průčelí s výlohami pro světlo na chodníku: [ax, az, bx, bz, nx, nz, začátek hrany v průčelí, délka průčelí, otevírací doby (packRooms)]… (normála ven z domu) */
function packShops(placed: PlacedBuilding[], shops: readonly RoomShop[]): Float32Array {
  const out: number[] = [];
  for (const b of placed) {
    if (!b.shopEdges?.size) continue;
    const p = b.rec.p, runs = wallRuns(p), s = ringArea(p) > 0 ? 1 : -1;
    for (const i of b.shopEdges) {
      if (b.passage?.opens[0][i]) continue;
      const j = (i + 1) % (p.length / 2), ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1];
      const l = Math.hypot(bx - ax, bz - az) || 1;
      const nx = ((bz - az) / l) * s, nz = (-(bx - ax) / l) * s, start = runs.start[i], run = runs.len[i];
      out.push(ax, az, bx, bz, nx, nz, start, run, frontRooms({ ax, az, bx, bz, nx, nz, start, run }, shops));
    }
  }
  return Float32Array.from(out);
}

/** Výsuvnou roletu dostane jen skutečné okenní pole plánu parteru. */
function packShutters(placed: PlacedBuilding[]): Float32Array {
  const out: number[] = [];
  for (const building of placed) {
    if (!building.shopPoints?.size || building.rec.minH || building.rec.id === LAZANSKY || building.rec.id === WIEHL || building.rec.id === SMETANA) continue;
    const ring = building.rec.p, count = ring.length / 2;
    const runs = wallRuns(ring), winding = ringArea(ring) > 0 ? 1 : -1;
    const fronts = shopFrontsForRing(ring, runs, building.shopPoints, building.arcades ?? [], building.coveredPassages ?? [], building.shopFullRuns, building.passage?.opens[0]);
    const openings = new Map<number, ReturnType<typeof shopFrontOpenings>>();
    for (const [edge, packed] of fronts.walls) {
      if (building.passage?.opens[0][edge] || building.arcades?.some(arcade => arcade.edge === edge)) continue;
      const next = (edge + 1) % count;
      const x = ring[2 * edge], z = ring[2 * edge + 1];
      const dx = ring[2 * next] - x, dz = ring[2 * next + 1] - z;
      const length = Math.hypot(dx, dz);
      if (length < 0.05) continue;
      let windows = openings.get(packed);
      if (!windows) { windows = shopFrontOpenings(packed, true); openings.set(packed, windows); }
      for (const window of windows) {
        const from = (window.u0 - runs.start[edge]) / length, to = (window.u1 - runs.start[edge]) / length;
        if (from < 0 || to > 1) continue;
        out.push(x + from * dx, z + from * dz, x + to * dx, z + to * dz, winding * dz / length, -winding * dx / length);
      }
    }
  }
  return Float32Array.from(out);
}

let sideFiles: { gardens: ReturnType<typeof gardenFiles>; fences: ReturnType<typeof fenceFiles>; trees: ReturnType<typeof gardenTreeFiles> } | null = null;

/** Uvolnění i nové načtení dlaždice ukončí opakování staršího zaměření. */
const surveyTurns = new Map<string, number>();
function newSurveyTurn(key: string): number {
  const turn = (surveyTurns.get(key) ?? 0) + 1;
  surveyTurns.set(key, turn);
  return turn;
}

async function loadTile(tx: number, tz: number, loadId?: number): Promise<void> {
  const key = tileKey(tx, tz);
  dropped.delete(key);
  const turn = newSurveyTurn(key);
  try {
    // Doplňky, které nestihly lhůtu: před odesláním se přidají rovnou, potom je hlavní vlákno dostane zvlášť.
    const late: TileExtras = {};
    let loaded: TileData | undefined;
    const add = (extras: TileExtras) => {
      Object.assign(late, extras);
      if (!loaded || tiles.get(key) !== loaded) return;
      Object.assign(loaded, extras);
      post({ t: 'tileExtras', tx, tz, extras });
    };
    const extra = Promise.all([sideFiles?.gardens.read(tx, tz, (gardens) => add({ gardens })), sideFiles?.fences.read(tx, tz, (fences) => add({ fences })), sideFiles?.trees.read(tx, tz, (gardenTrees) => add({ gardenTrees }))]);
    const file = tileFile(tx, tz), withIpr = isIprBuildingTile(file);
    const source = withIpr ? await readIprTile(file, !!ipr.get(tx, tz)) : undefined;
    const bytes = source?.bytes ?? (await unpackWorld(await fetchBuf(`${dataUrl}world/${file}`))).buffer;
    await roofHeightsReady;
    const t0 = performance.now();
    const t = source?.data ?? decodeTile(bytes);
    if (!source) withRoofHeights(t.buildings);
    fitTileRoads(t);
    const noTree = (x: number, z: number) => groundWater.sunk(x, z) || treeInUjezdCut(x, z);
    treesAshore(t, manifest.tileSize, noTree);
    t.rails = curveTracks(t.rails);
    fitKnownBuildings(t.buildings);
    const placing = furniture?.place(t);
    const parkingMapped = !!t.cars?.length;
    if (tz === -2 && (tx === 3 || tx === 4) && t.cars) alignKrizikovaSlots(t.cars);
    if (t.cars?.length) t.cars = filterParkingWater(t.cars, parkingShores, height, groundWater.riverLevelNear);
    const edge = loadEdgeRails(t);
    if (t.cars?.length && stopZones) t.cars = filterParkingStops(t.cars, stopZones);
    if (t.cars?.length) t.cars = filterParkingTrees(t.cars, [t.trees, ...await neighbourTrees(t)]);
    await edge;
    if (t.cars?.length) {
      const axes = new TrackAxes([...t.rails, ...edgeRails.get(key) ?? []]);
      if (!axes.empty) t.cars = filterParkingTracks(t.cars, (x, z) => axes.distance(x, z));
    }
    const furn = (await placing)?.slice();
    addLawns(t.areas, tx * manifest.tileSize, tz * manifest.tileSize, manifest.tileSize);
    addLawnTrees(t, tx * manifest.tileSize, tz * manifest.tileSize, manifest.tileSize);
    markWooded(t.areas, height);
    [t.gardens, t.fences, t.gardenTrees] = await extra;
    markGreenPaths(t.roads, t.areas, tx * manifest.tileSize, tz * manifest.tileSize, manifest.tileSize);
    const t1 = performance.now();
    const { infos, placed, signs, occupied } = placeBuildings(t);
    const houseNumbers = (t.houseNumbers || placed.some(b => b.rec.whole && hasSplitWings(b.rec.id)))
      ? placeHouseNumbers(t.houseNumbers ?? [], placed, { signs, occupied }) : undefined;
    // Pomalé čtení jiné dlaždice může obsadit frontu IPR i po načtení místního podkladu.
    // Bez usazení (nízký detail, dlaždice v dálce) stačí zaměřené plochy pro výšku kolizí.
    let survey: Map<number, IprFace[]> | null = null, surveying = false;
    let pendingSurvey: Promise<Map<number, IprFace[]> | null> | undefined;
    if (withIpr) {
      if (wantFit(tx, tz)) await waitForIpr(ipr.request(tx, tz));
      else {
        skippedFit.add(key);
        surveying = true;
        pendingSurvey = loadIprSurvey(() => iprFaces(tx, tz), () => surveyTurns.get(key) === turn).then(faces => {
          surveying = false;
          return survey = faces;
        });
        await waitForIpr(pendingSurvey);
      }
    }
    // Při prvním přiblížení může být LOD1 právě na cestě do scény.
    // Nestavět v tom případě LOD0 dvakrát, počkat níže na potvrzení výměny.
    const roofs = source?.compatible ? ipr.get(tx, tz) : undefined;
    const wasShared = sharedActive;
    let geo = pendingIpr.has(key) ? undefined : nearGeometry(tx, tz, t.pois, placed, nearRoofMap(tx, tz, roofs));
    const t2 = performance.now();
    const size = manifest.tileSize, streetTop = plantingHeight(terrain, t.roads, { minX: tx * size, minZ: tz * size, maxX: (tx + 1) * size, maxZ: (tz + 1) * size }, height);
    const trees = plantTile(t, size, streetTop, (x, z) => water.isWater(x, z), noTree);
    const t3 = performance.now();
    // silnice (agent D): pásy vozovek, chodníků a značení
    const ri = roadIndex ?? await roadAttempt;
    const t4 = performance.now();
    let roads = ri ? ri.build(t, terrain, cech?.deckAt, edgeRails.get(key), undefined, base.bridgeRails) : null;
    if (roads && t.cars?.length && stopZones) {
      const axes = new TrackAxes([...t.rails, ...edgeRails.get(key) ?? []]);
      if (!axes.empty) t.cars = clearPlatforms(t.cars, roads, axes, stopZones, tx, tz, manifest.tileSize);
    }
    // Potvrzení běžné dávky může rovnou spustit společnou výměnu.
    while (pendingIpr.has(key)) {
      await pendingIpr.get(key)!.done;
      geo = undefined;
    }
    if (source && !source.compatible && memberOf(tx, tz) && !dropped.has(key)) {
      incompatibleIpr.add(key);
      updateSharedRoof();
      await pendingIpr.get(key)?.done;
    }
    const latest = source?.compatible ? ipr.get(tx, tz) : undefined;
    // Kolizní plochy jsou stabilní vůči volbě detailu střech: budovy s osazeným IPR
    // modelem dají jeho nosné trojúhelníky, ostatní náhradní krytinu z OSM.
    const roofFaces = packWalkableRoofFaces(placed, b => withIpr && usesIprRoof(file, b.rec.id));
    const roofIndex = roofFaces ? buildRoofIndex(roofFaces, roofGrid(manifest.bbox)) : undefined;
    // Při čekání na silnice mohlo potvrzení změnit tutéž mapu na místě.
    // Detail střech podle polohy hráče v okamžiku odeslání (mezitím se mohla změnit).
    const drawn = nearRoofMap(tx, tz, latest);
    if (geo === undefined || latest !== roofs || drawn !== nearRoofMap(tx, tz, roofs) ||
        (wasShared !== sharedActive && memberOf(tx, tz))) {
      geo = nearGeometry(tx, tz, t.pois, placed, drawn);
    }
    const t5 = performance.now();
    const stages = { decode: t1 - t0, buildings: t2 - t1, trees: t3 - t2, roadsWait: t4 - t3, roads: t5 - t4 };
    if (!dropped.has(key)) {
      tiles.set(key, t);
      if (source && !source.compatible) incompatibleIpr.add(key);
      roofStuck.delete(key);
      if (latest) nearIpr.set(key, !!drawn?.size);
      else nearIpr.delete(key);
    }
    // Během čekání na IPR se mohly silnice právě načíst; dlaždice je dostane hned při prvním odeslání.
    if (!roads && roadIndex) roads = roadIndex.build(t, terrain, cech?.deckAt, edgeRails.get(key), undefined, base.bridgeRails);
    const cars = t.cars?.slice();
    const transfer: Transferable[] = [bytes, infos.buffer, ...geoTransfer(geo)];
    if (furn) transfer.push(furn.buffer);
    if (cars) transfer.push(cars.buffer);
    if (roofFaces) transfer.push(roofFaces.buffer);
    if (roofIndex) transfer.push(roofIndex.buffer);
    if (trees) transfer.push(trees.matrices.buffer, trees.infos.buffer);
    if (trees?.clearings) transfer.push(trees.clearings.buffer);
    if (roads) transfer.push(...roadGeoTransfer(roads));
    const arcades = packArcades(placed);
    const passages = placed.flatMap((b, i) => b.passage ? [[i, b.passage] as const] : []);
    const canopies = placed.flatMap((b, i) => b.canopyPosts === undefined ? [] : [[i, b.canopyPosts] as const]);
    const shops = packShops(placed, tileShops(tx, tz, t.pois));
    const shutters = packShutters(placed);
    const doorFronts = packDrawnDoors(placed, t.pois, occupied);
    transfer.push(shops.buffer, shutters.buffer, doorFronts.buffer);
    const flatIds: number[] = [], strips: number[] = [];
    placed.forEach((b, i) => {
      // Pozdní výměna IPR mění jen kresbu. Do kolizí proto nepatří
      // dočasné římsy ani plochá střecha náhradní geometrie.
      if (withIpr && usesIprRoof(file, b.rec.id)) {
        // Jen tyto římsy jsou trvalé v obou sítích. Plochou střechu nepřenášíme.
        if (!keepIprLedge(tx, tz, b.rec.id) &&
            !(b.rec.id === KOLOWRAT && file === 't_-3_-1.bin') &&
            !(b.rec.id === HERZOG && file === 't_-1_1.bin') &&
            !(b.rec.id === KLAROV_CORNICE && file === 't_-2_-1.bin') &&
            !(file === 't_0_1.bin' && b.rec.id === VACLAVSKE) &&
            !(file === 't_0_0.bin' && b.rec.id === DORFLER) &&
            !(file === 't_-1_0.bin' && rytirskaCornice(b.rec.id)) &&
            !(b.rec.id === TRZISTE_CORNICE && file === 't_-3_0.bin') &&
            !(josefovCornice(b.rec.id) && file === 't_-1_-1.bin')) return;
      } else if (b.flatTop) flatIds.push(i);
      if (b.ledges) for (let k = 0; k < b.ledges.length; k += 9) strips.push(i, ...b.ledges.slice(k, k + 9));
    });
    const flats = Uint32Array.from(flatIds), ledges = Float32Array.from(strips);
    transfer.push(flats.buffer, ledges.buffer);
    // Kolize podle střechy IPR osazené při načtení dlaždice (pozdní výměna mění jen kresbu).
    const surveyTop = (b: (typeof placed)[number], faces: Map<number, IprFace[]> | null, baseTop: number) => {
      if (isCastle(b.rec.id) || isHiddenBuilding(b.rec) || isChurchBuilding(b.rec) || b.rec.minH) return undefined;
      const measured = faces?.get(b.rec.id);
      return measured && iprSurveyTop(measured, baseTop);
    };
    const raised: number[] = [];
    placed.forEach((b, i) => {
      const roof = latest?.get(b.rec.id)?.iprRoof;
      // střecha bez stěn: podlaha i sloupky v kolizích končí na okapu, ne na hřebeni
      const top = b.canopyPosts ? canopyEave({ ...b, iprRoof: roof })
        : roof ? iprCollisionTop(roof, infos[i * 2 + 1]) : surveyTop(b, survey, infos[i * 2 + 1]);
      if (top !== undefined) raised.push(i, top);
    });
    const iprTops = raised.length ? Float32Array.from(raised) : undefined;
    const awaitsIprTops = surveying && loadId !== undefined;
    if (awaitsIprTops && pendingSurvey) {
      // Pole infos se předá hlavnímu vláknu. Pro pozdní doplněk stačí původní horní meze.
      const baseTops = placed.map((_, i) => infos[i * 2 + 1]);
      void pendingSurvey.then(faces => {
        if (!faces || tiles.get(key) !== t || dropped.has(key)) return;
        const values: number[] = [];
        placed.forEach((b, i) => {
          if (b.canopyPosts || latest?.has(b.rec.id)) return;
          const top = surveyTop(b, faces, baseTops[i]);
          if (top !== undefined) values.push(i, top);
        });
        if (!values.length) return;
        const tops = Float32Array.from(values);
        post({ t: 'tileExtras', tx, tz, extras: {}, ipr: { loadId, tops } }, [tops.buffer]);
      });
    }
    if (iprTops) transfer.push(iprTops.buffer);
    const greenPaths = t.roads.filter((r) => r.green).map((r) => r.id);
    Object.assign(t, late);
    loaded = t;
    post({ t: 'tile', tx, tz, loadId, awaitsIprTops, bytes, greenPaths, cars, furn, parkingMapped, infos, flats, ledges, roofFaces, roofIndex, iprTops, arcades, passages, canopies, signs, houseNumbers, shops, shutters, doorFronts, geo, trees, gardens: t.gardens, fences: t.fences, gardenTrees: t.gardenTrees, roads, ms: performance.now() - t0 - stages.roadsWait, stages }, transfer);
  } catch (e) {
    post({ t: 'tileError', tx, tz, message: (e as Error).message });
  }
}

function makeCanvas(px: number): OffscreenCanvas | null {
  return typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(px, px);
}

/** podíl volné oblohy pro texturu px × px */
function skyPlan(rect: Rect, px: number, buildings: ShadeBuilding[]): FarGround['sky'] {
  // plán budov hrubší než textura: kolem hráče 2 m, celé město 6 m na pixel (zastínění se mění po desítkách metrů)
  const n = Math.min(px / 2, Math.max(px / 4, Math.round((rect.maxX - rect.minX) / 6))), mask = makeCanvas(n)?.getContext('2d', { willReadFrequently: true });
  if (!mask) return undefined;
  paintMask(mask, rect, n, buildings);
  return { open: openSky(mask.getImageData(0, 0, n, n).data, n, n / (rect.maxX - rect.minX)), n };
}

/** pixely pro GPU (postupný upload na hlavním vlákně, v alfě zastínění zástavbou) + zmenšená bitmapa pro minimapu a mapu */
function exportTex(cv: OffscreenCanvas, g: OffscreenCanvasRenderingContext2D, mapPx: number, sky: FarGround['sky'], withGreen = false): { tex: GroundTex; transfer: Transferable[] } {
  const px = cv.width;
  const data = g.getImageData(0, 0, px, px).data;
  const rgba = data.buffer as ArrayBuffer;
  // Plné rozlišení předlohy země (2048² = 0,5 m/px, 512 KiB), bez zmenšení.
  const green = withGreen ? packGreenCells(data, px, px) : undefined;
  if (sky) writeAlpha(data, px, sky.open, sky.n);
  const small = new OffscreenCanvas(mapPx, mapPx);
  small.getContext('2d')!.drawImage(cv, 0, 0, mapPx, mapPx);
  const map = small.transferToImageBitmap();
  // RGBA i mapa mají vlastní úložiště. Plátno 4096² (64 MiB) už při stavbě vzdálených bloků nepotřebujeme.
  cv.width = 0;
  const tex: GroundTex = { rgba, px, map };
  const transfer: Transferable[] = [rgba, map];
  if (green) {
    const bits = green.bits.buffer as ArrayBuffer;
    tex.green = { bits, px: green.px };
    transfer.push(bits);
  }
  return { tex, transfer };
}

function paintDetail(id: number, rect: Rect, px: number): void {
  const cv = makeCanvas(px);
  const g = cv?.getContext('2d', { willReadFrequently: true });
  if (!cv || !g) { post({ t: 'detail', id, rect, tex: null }); return; }
  const areas = [], roads = [], rails = [], gardens = [], buildings: ShadeBuilding[] = [];
  for (const t of tiles.values()) {
    const x0 = t.tx * manifest.tileSize, z0 = t.tz * manifest.tileSize;
    if (x0 > rect.maxX + 150 || x0 + manifest.tileSize < rect.minX - 150 || z0 > rect.maxZ + 150 || z0 + manifest.tileSize < rect.minZ - 150) continue;
    areas.push(...t.areas); roads.push(...t.roads); rails.push(...t.rails); gardens.push(...t.gardens ?? []);
    buildings.push(...t.buildings);
  }
  areas.push(...base.water);
  const materials = new GroundMaterialMask(rect, px);
  paintGround(g, rect, px, { areas, gardens, roads, rails, buildings: buildings.map((b) => b.p), materials, ...groundWater });
  const { tex, transfer } = exportTex(cv, g, 1024, skyPlan(rect, px, buildings), true);
  materials.markEdges();
  tex.materials = materials.data.buffer as ArrayBuffer;
  post({ t: 'detail', id, rect, tex }, [...transfer, tex.materials]);
}

function lodBuildings(lt: LodData['tiles'][number]) {
  const buildings = lt.tx === -2 && lt.tz === -1
    ? lt.buildings.concat(tollhouseOverview(lt.buildings)) : lt.buildings;
  return buildings.filter(b => !isHiddenBuilding(b)).map(b => {
    fitMalovankaBuilding(b);
    if (isCityWall(b)) return { b, base: 0, tx: lt.tx, tz: lt.tz };
    const { base, max } = buildingLevels(customLodPlan(b.id) ?? b.p, b.id);
    return { b: { ...b, h: b.h + (max - base) }, base, tx: lt.tx, tz: lt.tz };
  });
}

function iprLodGeometry(lt: LodData['tiles'][number], list: ReturnType<typeof lodBuildings>, roofs?: Map<number, PlacedBuilding>) {
  const source = roofs && iprSources.get(tileFile(lt.tx, lt.tz));
  const added = source && roofs && iprLodAdditions(lt, source.buildings, roofs, lodIds);
  // Původní seznam používají také LOD2 a LOD3.
  return buildLodGeometry(added?.length ? [...list, ...added] : list, height, true, roofs, source?.neighbours, lodWings(roofLevel));
}

const readFarGround = () => Promise.all([readOverview(), fetchBuf(`${dataUrl}world/overview.bin`).then(unpackWorld)]);

/** podklady přehledové textury celého města */
function farGroundOf(lod: LodData, ovBuf: Awaited<ReturnType<typeof unpackWorld>>, px: number): FarGround {
  const ov = decodeOverview(ovBuf), rect = manifest.bbox;
  const buildings = lod.tiles.flatMap((lt) => lt.buildings);
  addLawns(ov.areas);
  markWooded(ov.areas, height);
  return { layers: { areas: ov.areas, roads: ov.roads, rails: ov.rails, buildings: buildings.map((b) => b.p), ...groundWater }, rect, px, sky: skyPlan(rect, px, buildings) };
}

/** čeká na zahrady, pak se uvolní */
let farGround: FarGround | undefined;
let gardenRepaint: GardenRepaint | undefined;
/** dlaždice, které worker právě načítá nebo staví */
let loadingTiles = 0;

/** Zahrady do přehledu města po dílcích. Worker obnovený po pádu si podklady stáhne znovu. */
async function paintGardenPatches(overviewPx: number): Promise<void> {
  const g = makeCanvas(PATCH_PX)?.getContext('2d', { willReadFrequently: true });
  if (g) {
    const repaint = gardenRepaint = new GardenRepaint(() => gardenOverview(dataUrl), async (shapes) => {
      if (!farGround) {
        const [lod, ovBuf] = await readFarGround();
        overviewLoad = undefined;
        // příprava drží worker stovky ms a po jeho obnově hráč zrovna čeká na okolí
        await repaint.idle();
        farGround = farGroundOf(lod, ovBuf, overviewPx);
      }
      const patches = gardenPatches(farGround, shapes);
      return patches.map(({ x, y, paint }, i) => () => {
        const rgba = paint(g).buffer;
        post({ t: 'overviewPatch', x, y, px: PATCH_PX, rgba, last: i === patches.length - 1 }, [rgba]);
      });
    }, () => loadingTiles > 0);
    await repaint.run();
  }
  gardenRepaint = farGround = undefined;
}

async function loadFar(overviewPx: number): Promise<void> {
  const t0 = performance.now();
  const [lod, ovBuf] = await readFarGround();
  overviewLoad = undefined;
  // Vedlejší oddíl smí otevřít až loadTile, nikoliv přehled celého města.
  const surveys = lod.tiles.filter(({ tx, tz }) => {
    const file = tileFile(tx, tz);
    if (!isIprBuildingTile(file) || Object.hasOwn(catalogParts, file)) return false;
    if (!wantFit(tx, tz)) skippedFit.add(tileKey(tx, tz));
    return wantFit(tx, tz);
  });
  const firstSurveys = Promise.all(surveys.map(({ tx, tz }) => ipr.request(tx, tz)));
  // přehledová textura celého města, zahrady přijdou až po startu
  const cv = makeCanvas(overviewPx);
  const g = cv?.getContext('2d', { willReadFrequently: true });
  const rect = manifest.bbox;
  const ground = farGroundOf(lod, ovBuf, overviewPx);
  if (cv && g) {
    farGround = ground;
    paintGround(g, rect, overviewPx, ground.layers);
    const { tex, transfer } = exportTex(cv, g, 2048, ground.sky);
    post({ t: 'overview', rect, tex }, transfer);
  } else post({ t: 'overview', rect, tex: null });
  // LOD1 bloky po dlaždicích (hlavní vlákno je skládá do jednoho BatchedMesh) a hrubší LOD2/LOD3 pro velkou
  // vzdálenost (bez malých budov, obrysy jako obdélníky); instance dlaždice mezi nimi přepíná podle vzdálenosti
  const built: Extract<FromWorker, { t: 'lodTiles' }>['list'] = [];
  let vertices = 0, indices = 0;
  /** velikosti po úrovních (LOD1, LOD2, LOD3): každá úroveň má vlastní BatchedMesh (Buildings.initLod) */
  const levels = [0, 1, 2].map(() => ({ vertices: 0, indices: 0 }));
  // První pokusy běží souběžně už při přípravě přehledu. Ani pomalý podklad OSM nezdrží celé město.
  await waitForIpr(firstSurveys);
  // Před prvním LOD1 může dobíhat výměna již načtené LOD0.
  while (pendingIpr.size) await Promise.all([...pendingIpr.values()].map(p => p.done));
  for (const lt of lod.tiles) {
    const list = lodBuildings(lt), key = tileKey(lt.tx, lt.tz), roofs = ipr.get(lt.tx, lt.tz);
    const full = iprLodGeometry(lt, list, roofs);
    if (!full) continue;
    // Nižší detail střech: blok bez IPR, slot ale pojme i plnou verzi pro přepnutí za běhu.
    const geo = roofs?.size && !wantLod() ? iprLodGeometry(lt, list, undefined) ?? full : full;
    // Pozdní výměnu (rozpracovaný pokus, dosud nenavštívený oddíl) i
    // společnou střechu musí pojmout slot v dávce. Rezerva podle dlaždice
    // z tabulky, větší výměnu Buildings odmítne celou (bez dalšího volání).
    const file = tileFile(lt.tx, lt.tz);
    const late = ipr.canRecover(lt.tx, lt.tz) || (isIprBuildingTile(file) && !ipr.hasRequested(lt.tx, lt.tz));
    const tableReserve = late || memberOf(lt.tx, lt.tz) ? iprLodReserve(file) : undefined;
    const size = (g: typeof geo) => ({ vertices: g.position.length / 3, indices: g.index.length });
    const swap = geo === full ? tableReserve : lodSwapReserve(size(geo), size(full), tableReserve);
    // Bez křídel musí slot pojmout i jejich pozdější zapnutí ve vysokém detailu.
    const winged = lodWings(roofLevel), extra = winged ? undefined : lodWingReserve(list);
    const reserveIpr = extra?.vertices ? { vertices: (swap?.vertices ?? 0) + extra.vertices, indices: (swap?.indices ?? 0) + extra.indices } : swap;
    const canUpgrade = late || !!roofs?.size || memberOf(lt.tx, lt.tz);
    const far = [2, 3].map((l) => buildLodQuadrants(simplifyLodList(list, LOD_MIN_AREA[l], l === 2),
      (lt.tx + 0.5) * manifest.tileSize, (lt.tz + 0.5) * manifest.tileSize));
    // Každé čtení přes storedLod dekóduje vlastní budovy. Zdrojové bajty se nemění ani nepřenášejí.
    const source = encodeLod({ tiles: [lt] });
    lodSources.set(key, source);
    if (memberOf(lt.tx, lt.tz)) sharedLod.set(key, source);
    lodWinged.set(key, winged);
    if (canUpgrade) {
      lodIpr.set(key, geo === full && !!roofs?.size);
    }
    built.push({ tx: lt.tx, tz: lt.tz, geo, far, ...(reserveIpr && { reserveIpr }) });
    if (late) farIpr.set(key, source);
    if (reserveIpr) {
      levels[0].vertices += reserveIpr.vertices;
      levels[0].indices += reserveIpr.indices;
    }
    for (const [l, g] of [geo, ...far].entries()) {
      for (const part of Array.isArray(g) ? g : [g]) {
        if (!part) continue;
        vertices += part.position.length / 3; indices += part.index.length;
        levels[l].vertices += part.position.length / 3; levels[l].indices += part.index.length;
      }
    }
  }
  post({ t: 'lodInit', tiles: built.length, vertices, indices, levels });
  for (let i = 0; i < built.length; i += 24) {
    const list = built.slice(i, i + 24);
    post({ t: 'lodTiles', list }, list.flatMap((x) => [x.geo, ...x.far].flatMap(g => geoTransfer(g))));
  }
  post({ t: 'farDone', ms: performance.now() - t0 });
  updateSharedRoof();
  // les v dálce až nakonec, ať nezdrží první město na obrazovce
  post(...farWoodsMessage(plantFar(ground.layers.areas, manifest.tileSize, height)));
}

self.onmessage = (ev: MessageEvent<ToWorker>) => {
  const m = ev.data;
  try {
    switch (m.t) {
      case 'iprApplied': pendingIpr.get(m.key)?.finish(m.ok); break;
      case 'ping': post({ t: 'pong' }); break;
      case 'roofView':
        if (m.level !== roofLevel) for (const key of [...nearIpr.keys(), ...lodIpr.keys()]) roofRecheck.add(key);
        roofLevel = m.level;
        roofPos = { x: m.x, z: m.z };
        syncRoofDetail();
        break;
      case 'restore': {
        addLawns(m.data.areas, m.data.tx * manifest.tileSize, m.data.tz * manifest.tileSize, manifest.tileSize);
        markWooded(m.data.areas, height);
        markGreenPaths(m.data.roads, m.data.areas, m.data.tx * manifest.tileSize, m.data.tz * manifest.tileSize, manifest.tileSize);
        const key = tileKey(m.data.tx, m.data.tz);
        tiles.set(key, m.data);
        void loadEdgeRails(m.data).then(() => { if (roadIndex && tiles.get(key) === m.data && !dropped.has(key)) postTileRoads(m.data, roadIndex); });
        break;
      }
      case 'init':
        dataUrl = m.dataUrl;
        sideFiles = { gardens: gardenFiles(dataUrl), fences: fenceFiles(dataUrl), trees: gardenTreeFiles(dataUrl) };
        manifest = m.manifest;
        worldTileKeys = new Set((manifest.list ?? []).map(([tx, tz]) => tileKey(tx, tz)));
        parkingTreeCache.clear();
        terrain = m.terrain;
        shopCrowdPlaces = new CrowdPlaces(m.crowdSpots ?? []);
        setRoofHeights(m.roofHeights ?? null);
        tramTiles = new Set(tramTileKeys(m.tramShapes ?? []));
        edgeRails.clear();
        railCache.clear();
        tramStops = (m.crowdSpots ?? []).filter((s) => s.boost === TRAM_SPOT.boost && s.r === TRAM_SPOT.r);
        busStops = (m.crowdSpots ?? []).filter((s) => s.boost === BUS_SPOT.boost && s.r === BUS_SPOT.r);
        stopZones = m.parkingStops ? new StopZones(m.parkingStops) : null;
        furniture = m.tramShapes ? new FurniturePlacer(m.tramShapes, manifest.tileSize, (key) => worldTileKeys.has(key), tileRails, { height, water: (x, z) => water.isWater(x, z) }) : null;
        setupIpr(m.terrainSha);
        base = decodeBase(m.base);
        heightBefore = groundBefore(terrain, m.raised);
        footBefore = groundBeforeFit(terrain, m.fitted);
        houseGround = houseSampler(terrain, heightBefore, footBefore);
        canal = canalOf(base.water);
        parkingShores = shoreRings(base.water);
        groundWater = groundWaterSampler(base.water, terrain, manifest.bbox, m.river ?? null, heightBefore);
        cech = prepareCech(base, terrain);
        passagesAt = passagePlanner(base.passages.filter(isBuildingPassage), height);
        water = new WaterMask(manifest.bbox, 4, base.water);
        // silnice (agent D): graf je volitelný (bez roads.bin se silnice nekreslí), po výpadku se zkouší znovu
        roadEpoch++;
        if (roadTimer !== undefined) { clearTimeout(roadTimer); roadTimer = undefined; }
        roadIndex = null;
        roadInFlight = false;
        roadFails = 0;
        roadAttempt = Promise.resolve(null);
        void startRoadsLoad();
        break;
      case 'stationFloor': stationFloor = stationHeight(m.faces); break;
      case 'roofHeights': setRoofHeights(m.heights); break;
      case 'tile':
        loadingTiles++;
        void loadTile(m.tx, m.tz, m.loadId).finally(() => { loadingTiles--; });
        break;
      case 'drop': {
        const k = tileKey(m.tx, m.tz);
        tiles.delete(k);
        edgeRails.delete(k);
        nearIpr.delete(k);
        if (incompatibleIpr.delete(k) && memberOf(m.tx, m.tz)) updateSharedRoof();
        dropped.add(k);
        newSurveyTurn(k);
        break;
      }
      case 'detail':
        paintDetail(m.id, m.rect, m.px);
        break;
      case 'far':
        loadFar(m.overviewPx).catch((e) => post({ t: 'farError', message: (e as Error).message }));
        break;
      case 'gardens':
        paintGardenPatches(m.overviewPx).catch((e) => console.warn('Zahrady v přehledu města:', (e as Error).message));
        break;
      case 'farLamps':
        fetchBuf(`${dataUrl}world/overview.bin`).then(unpackWorld).then((buf) => {
          const { roads, bbox } = decodeOverview(buf), lamps = layoutFarLamps(roads, bbox);
          post({ t: 'farLamps', lamps }, [lamps.buffer]);
        }).catch(() => post({ t: 'farLamps', lamps: null }));
        break;
      case 'online':
        retryRoadsNow();
        gardenRepaint?.retryNow();
        retryIprNow();
        break;
      case 'resume':
        // Naplánovaný pokus mají silnice jen po chybě; rozběhnuté stahování by se jinak spustilo podruhé.
        if (roadTimer !== undefined) retryRoadsNow();
        gardenRepaint?.retryNow();
        retryIprNow();
        break;
    }
  } catch (e) {
    post({ t: 'error', message: (e as Error).message });
  }
};

// Worker může dostat online i sám; hlavní vlákno ho navíc posílá zprávou.
(self as unknown as { addEventListener?: (type: string, listener: () => void) => void }).addEventListener?.('online', () => { retryRoadsNow(); gardenRepaint?.retryNow(); retryIprNow(); });
