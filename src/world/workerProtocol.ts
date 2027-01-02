import type { GardenRec } from '../data/gardenCodec.mjs';
import type { ArcadeMessage } from './arcades';
import type { PassagePlan } from './passageShape';
import lodReserve from '../data/iprLodReserve.json';

import type { HouseNumberPlate } from './houseNumberLayout';
import type { ShopSign } from './shopSignLayout';
// Zprávy mezi hlavním vláknem (WorldStream) a workerem světa (worldWorker.ts).
import type { TerrainData, TileData, WorldManifest } from '../data/types';
import type { GeoArrays } from './buildingGeometry';
import type { FarWoods } from './farWoods';
import type { RoofDetail } from './roofDetail';
import type { RoofHeights } from './roofHeights';
import type { Rect } from './groundPaint';
import type { RiverData } from './river';
import type { RoadGeo } from '../roads/roadGeometry';
import type { CrowdSpot } from '../city/crowdPlaces';

/** doplňky dlaždice z vlastních souborů (world/gardens.ts) */
export type TileExtras = Pick<TileData, 'gardens' | 'fences' | 'gardenTrees'>;

export type ToWorker =
  | { t: 'stationFloor'; faces: Float32Array }
  | { t: 'ping' }
  /** Výsledek společné výměny LOD0/1 před dalším načtením dlaždice. */
  | { t: 'iprApplied'; key: string; ok: boolean }
  | { t: 'restore'; data: TileData }
  | { t: 'init'; dataUrl: string; manifest: WorldManifest; terrain: TerrainData; base: ArrayBuffer; terrainSha: string | null; /** uzly terénu zvednuté u Čertovky a jejich původní výšky (canal.ts) */ raised?: Map<number, number> | null; /** uzly terénu posunuté u nájezdů mostů a jejich původní výšky (startTerrain.ts) */ fitted?: Map<number, number> | null; river?: RiverData | null; crowdSpots?: CrowdSpot[]; /** kóty střech; 'wait' = teprve přijdou zprávou roofHeights */ roofHeights?: RoofHeights | null | 'wait'; /** osy linek tramvají z GTFS (průjezdný profil pro mobiliář) */ tramShapes?: readonly ArrayLike<number>[]; /** zastávky [x, z, směr]… (`parkingStops`), v jejichž prostoru se neparkuje */ parkingStops?: Float32Array }
  /** kóty střech IPR (#1419), nebo null, když se nenačetly: dlaždice i LOD na tuto zprávu čekají */
  | { t: 'roofHeights'; heights: RoofHeights | null }
  /** načíst dlaždici, postavit LOD0 geometrii budov a stromy */
  | { t: 'tile'; tx: number; tz: number; loadId?: number }
  /** dlaždice už není potřeba (uvolnit cache workeru) */
  | { t: 'drop'; tx: number; tz: number }
  /** namalovat detailní texturu země pro obdélník z načtených dlaždic */
  | { t: 'detail'; id: number; rect: Rect; px: number }
  /** načíst lod.bin + overview.bin, postavit LOD1 bloky po regionech a namalovat přehled */
  | { t: 'far'; overviewPx: number }
  /** po startu hry stáhnout přehled zahrad a domalovat ho do přehledové textury (overviewGardens.ts) */
  | { t: 'gardens'; overviewPx: number }
  /** polohy lamp ulic celého města z přehledu (city/farLamps.ts, jen Ultra) */
  | { t: 'farLamps' }
  /** detail střech IPR (#886) a poloha ohniska, od které se počítá vzdálenost (world/roofDetail.ts) */
  | { t: 'roofView'; level: RoofDetail; x: number; z: number }
  /** síť je zpět: worker hned zkusí znovu to, co čeká na retryDelay */
  | { t: 'online' }
  /** hráč se vrátil na kartu: jako `online`, ale silnice jen po chybě, zdravé stahování běží dál */
  | { t: 'resume' };

export interface TreeArrays {
  /** matice instancí (16 floatů na strom) */
  matrices: Float32Array;
  /** trojice [druh (data/treeKinds.mjs), varianta 0–1, výška v m] */
  infos: Float32Array;
  count: number;
  /** prvních `fixed` je z OSM, na ty nemá vliv hustota stromů z nastavení */
  fixed: number;
  /** vynechané indexy v zamíchané procedurální části, pro zachování původní hustoty */
  clearings?: Uint32Array;
}

export interface GroundTex { rgba: ArrayBuffer; px: number; map: ImageBitmap; materials?: ArrayBuffer; green?: { bits: ArrayBuffer; px: number } }

export interface LodReserve { vertices: number; indices: number }

// Výchozí rezerva LOD1 pro dlaždici mimo tabulku (nové dávky před přegenerováním).
export const IPR_LOD_RESERVE: LodReserve = { vertices: 2304, indices: 3072 };

/** Rezerva LOD1 pro pozdní výměnu IPR v dávce: přírůstek celé dlaždice
 * s okrajem z `iprLodReserve.json` (test `tests/unit/iprLodReserve.test.mjs`).
 * Výměna, která se nevejde, se odmítne celá, samostatná geometrie nevzniká. */
export function iprLodReserve(file: string): LodReserve {
  const entry = (lodReserve as Record<string, number[] | undefined>)[file];
  return entry ? { vertices: entry[0], indices: entry[1] } : IPR_LOD_RESERVE;
}

export interface IprUpdate { tx: number; tz: number; near?: (GeoArrays | null)[]; lod?: GeoArrays }

export type FromWorker =
  | { t: 'pong' }
  | { t: 'tile'; tx: number; tz: number; loadId?: number; awaitsIprTops?: boolean; bytes: ArrayBuffer; /** id cest v zeleni (RoadRec.green), hlavní vlákno dlaždici rozbaluje samo */ greenPaths?: number[]; /** Worker-filtered mapped parking slots. */ cars?: Float32Array; /** mobiliář mimo průjezd tramvají, spočítaný i s kolejemi sousedů */ furn?: Float32Array; parkingMapped?: boolean; /** [base, top] pro každou budovu */ infos: Float32Array; /** podloubí budov i s chodbami za jejich koncem (`packArcades`), sdílí geometrie i kolize */ arcades?: ArcadeMessage; flats?: Uint32Array; ledges?: Float32Array; /** šikmé střechy LOD0: XYZ×3 pro každý horní trojúhelník */ roofFaces?: Float32Array; roofIndex?: Int32Array; /** kolize budov se střechou IPR vyšší než OSM: [index budovy, horní mez]… (revize 981 F) */ iprTops?: Float32Array; passages?: readonly (readonly [number, PassagePlan])[]; /** střechy bez stěn: [index budovy, sloupky] */ canopies?: readonly (readonly [number, number[][] | null])[]; /** průčelí s výlohami: [ax, az, bx, bz, nx, nz]… */ shops?: Float32Array; shutters?: Float32Array; /** středy nakreslených dveří: [index budovy, x, z, nx, nz]… (world/doorFronts.ts) */ doorFronts?: Float32Array; signs: ShopSign[]; houseNumbers?: HouseNumberPlate[]; /** LOD0 budovy po kvadrantech */ geo: (GeoArrays | null)[] | null; trees: TreeArrays | null; /** zahrady podle katastru (world/gardens.ts) */ gardens?: GardenRec[]; /** ploty z OSM */ fences?: Float32Array; gardenTrees?: Float32Array; /** silnice po kvadrantech (src/roads) */ roads?: (RoadGeo | null)[] | null; /** čas práce workeru (bez čekání na roads.bin) a jeho rozpad po fázích */ ms: number; stages?: Record<string, number> }
  | { t: 'tileError'; tx: number; tz: number; message: string }
  /** doplňky, které dorazily až po odeslání dlaždice */
  | { t: 'tileExtras'; tx: number; tz: number; extras: TileExtras; ipr?: { loadId: number; tops: Float32Array } }
  /** textura země: RGBA px × px (řádek 0 = minZ) pro postupný upload + menší bitmapa pro mapy */
  | { t: 'detail'; id: number; rect: Rect; tex: GroundTex | null }
  | { t: 'overview'; rect: Rect; tex: GroundTex | null }
  /** čtvercový dílek přehledové textury se zahradami od bodu [x, y] */
  | { t: 'overviewPatch'; x: number; y: number; px: number; rgba: ArrayBuffer; last: boolean }
  /** koruny lesů celého města pro pohled z dálky (farWoods.ts) */
  | { t: 'farWoods'; woods: FarWoods }
  /** [x, z]…; null = přehled se nepodařilo stáhnout */
  | { t: 'farLamps'; lamps: Float32Array | null }
  /** LOD1: celkové velikosti (pro alokaci BatchedMesh), pak dávky geometrií po dlaždicích */
  | { t: 'lodInit'; tiles: number; vertices: number; indices: number; levels: { vertices: number; indices: number }[] }
  | { t: 'lodTiles'; list: { tx: number; tz: number; geo: GeoArrays; /** LOD2, LOD3 po čtyřech kvadrantech (null = prázdný) */ far: (GeoArrays | null)[][]; reserveIpr?: LodReserve }[] }
  | ({ t: 'iprUpgrade'; mate?: IprUpdate } & IprUpdate)
  /** pozdní doplnění silničních pásů pro už načtenou dlaždici (obnova roads.bin) */
  | { t: 'roads'; tx: number; tz: number; roads: (RoadGeo | null)[] | null }
  | { t: 'farDone'; ms: number }
  /** vzdálené bloky a přehledová textura se nenačetly (hlavní vlákno je po prodlevě vyžádá znovu) */
  | { t: 'farError'; message: string }
  | { t: 'error'; message: string };

export type GeoTransfer = GeoArrays | null | GeoTransfer[];

export function geoTransfer(g: GeoTransfer): ArrayBuffer[] {
  if (Array.isArray(g)) return g.flatMap((x) => geoTransfer(x));
  return g ? [g.position.buffer, g.normal.buffer, g.color.buffer, g.extra.buffer, g.index.buffer, ...(g.passageFacade ? [g.passageFacade.ranges.buffer, g.passageFacade.cuts.buffer] : [])] as ArrayBuffer[] : [];
}
