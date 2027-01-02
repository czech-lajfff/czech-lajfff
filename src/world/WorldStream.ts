import { tileCacheMode } from '../data/dataPath';
import { reportWorkerAssetFailure } from '../core/workerAssetFailure';
import { placeStationShelter } from './prubezna';
import { withoutStationGates } from '../vehicles/stationGates';
import { withoutTunnelParking } from './vysehradStreet';
import type { LandmarkArea } from './landmarkQueue';
import type { RoofDetail } from './roofDetail';
import { fitLetnaTile } from '../roads/letnaPortal';
import { fitNarrowTile } from '../roads/narrowStreets';
import { fitRingTile } from '../roads/ringPortals';
import { fitKnownBuildings } from './knownBuildings';
import type { HouseNumberPlate } from './houseNumberLayout';
import { alignKrizikovaSlots } from '../data/krizikovaParking.mjs';
import type { ShopSign } from './shopSignLayout';
import type { ShopFront } from './lampLight';
import type { BaseData, TerrainData, TileData, WorldManifest, RoadRec, PoiRec, AreaRec, BuildingRec, RailRec } from '../data/types';
import { decodeTile, tileFile, tileKey, unpackWorld } from '../data/worldCodec.mjs';
import { curveTracks } from '../roads/trackCurve';
import { squareFurniture } from '../city/squareFurniture';
import type { BuildingInfo } from './Buildings';
import { unpackArcades } from './arcades';
import { sampleHeight } from './heightfield';
import type { GeoArrays } from './buildingGeometry';
import type { Rect } from './groundPaint';
import type { FarWoods } from './farWoods';
import type { IprUpdate, LodReserve, FromWorker, ToWorker, TreeArrays, GroundTex } from './workerProtocol';
import { applyRoofHeights, ROOF_HEIGHTS_WAIT_MS, type RoofHeights, type RoofHeightsRequest } from './roofHeights';
import { canalOf, groundBefore, groundBeforeFit, houseSampler, raiseBanks, type Canal } from './canal';
import { groundBeforeBridges } from './startTerrain';
import { setCanopyHeights } from './openCanopy';
import type { RoadGeo } from '../roads/roadGeometry';
import type { RiverData } from './river';
import { TileRetry, RestartLimit, retryDelay } from './tileRetry';
import { fetchIdleBytes } from '../data/idleFetch';
import { placeQuayPath, placeQuayRecycling } from './quayStreet';
import { clearRailway, separateBenches } from '../city/furnitureFoot';
import type { TramClearance } from '../transit/tramClearance';
import type { CrowdSpot } from '../city/crowdPlaces';

const MUSEUM_TILE_IDLE_MS = 15_000;
const islandsOf = (roads?: (RoadGeo | null)[] | null) => roads?.find((g) => g?.islands)?.islands;

/** Načtená dlaždice světa (data jsou platná, dokud nepřijde onTileUnloaded). */
export interface LoadedTile {
  key: string;
  tx: number;
  tz: number;
  loadId?: number;
  awaitsIprTops?: boolean;
  /** obdélník dlaždice v lokálních metrech */
  rect: Rect;
  data: TileData;
  /** budovy dlaždice s výškou terénu (base) a střechy (top) */
  infos: BuildingInfo[];
  /** šikmé střechy LOD0: XYZ×3 pro každý horní trojúhelník */
  roofFaces?: Float32Array;
  /** Index ploch po buňkách, vypočítaný mimo hlavní vlákno. */
  roofIndex?: Int32Array;
  /** nástupní ostrůvky ve vozovce (transit/stopStand.ts) */
  islands?: Float32Array;
  /** průčelí s výlohami (světlo na chodníku, world/lampLight.ts) */
  shops: ShopFront[];
  shutters?: ShopFront[];
  /** středy nakreslených dveří: [index budovy, x, z, nx, nz]… (world/doorFronts.ts) */
  doorFronts?: Float32Array;
  signs?: ShopSign[];
  houseNumbers?: HouseNumberPlate[];
  /** geometrie pro vykreslení (jen pro Game, po vytvoření meshů se zahodí) */
  render?: { /** LOD0 budovy po kvadrantech */ geo: (GeoArrays | null)[] | null; trees: TreeArrays | null; /** geometrie silnic po kvadrantech (src/roads/RoadMeshes) */ roads?: (RoadGeo | null)[] | null };
}

export type TileListener = (tile: LoadedTile) => void;

/**
 * Streaming světa po dlaždicích 500 × 500 m.
 *
 * API pro herní systémy (chodci, dveře, parkovací místa, lampy…):
 *  - `onTileLoaded.push(fn)`: fn(tile) se zavolá pro každou nově načtenou dlaždici (budovy, silnice, POI, plochy, stromy),
 *  - `onTileUnloaded.push(fn)`: fn(tile) před uvolněním; systém má odstranit vše, co si z dlaždice vytvořil,
 *  - `forEachTile(fn)` / `tilesNear(x, z, r)`: dotaz na právě načtené dlaždice (např. při registraci posluchače pozdě),
 *  - `version` se zvýší při každé změně množiny dlaždic.
 * Dlaždice se načítají podle vzdálenosti od „ohniska“ (hráč / vozidlo), viz update().
 * Parsování a stavba geometrie běží ve Web Workeru (worldWorker.ts), sem chodí jen typovaná pole.
 * Posluchači nové dlaždice se volají postupně v časovém rozpočtu snímku (každý snímek aspoň jeden), takže
 * dlaždice je v `tiles` od prvního posluchače a hotová (`pendingApply` = 0) o pár snímků později; pořadí
 * posluchačů zůstává. Uvolnění rozpracované dlaždice nejdřív dokončí zbývající posluchače.
 */
export class WorldStream {
  readonly tiles = new Map<string, LoadedTile>();
  readonly onTileLoaded: TileListener[] = [];
  private readonly requiredListeners = new Set<TileListener>();

  /** Jen instalace nutná pro bezpečný pohyb. Její selhání vyžaduje nové načtení dlaždice. */
  onRequiredTileLoaded(fn: TileListener): void {
    this.requiredListeners.add(fn);
    this.onTileLoaded.push(fn);
  }

  readonly onParkingChanged: TileListener[] = [];
  /** před jednorázovým výběrem místa podle kolizí (cíl přesunu, místo mise): postavit, co čeká ve frontě */
  prepareSite?: (x: number, z: number) => void;
  /** památky u cíle přesunu, které ještě čekají na dlaždice (`waitForTravel` na ně krátce počká) */
  waitingSites?: (x: number, z: number) => LandmarkArea[];
  /** dlaždice, které se mají stáhnout a zpracovat před ostatním okolím; jeden záznam na běžící požadavek */
  private readonly priorities = new Set<ReadonlySet<string>>();
  readonly onTileUnloaded: TileListener[] = [];
  /** průjezdný profil tramvají: umístění značek, lamp a mobiliáře */
  tramClear: TramClearance | null = null;
  /** id cest z OSM bez veřejného osvětlení (city/unlitPaths.ts) */
  unlitPaths: ReadonlySet<number> = new Set();
  /** LOD1 bloky celého města a přehledová textura (načítají se po startu) */
  /** levels = velikosti geometrií po úrovních LOD1, LOD2, LOD3 */
  readonly onLodInit: ((tiles: number, vertices: number, indices: number, levels: { vertices: number; indices: number }[]) => void)[] = [];
  readonly onLodTile: ((tx: number, tz: number, geo: GeoArrays, far: (GeoArrays | null)[][], reserveIpr?: LodReserve) => void)[] = [];
  onIprUpgrade?: (key: string, near?: (GeoArrays | null)[], lod?: GeoArrays, mate?: IprUpdate) => void;
  readonly onOverview: ((tex: GroundTex, rect: Rect) => void)[] = [];
  onOverviewPatch: ((patch: Extract<FromWorker, { t: 'overviewPatch' }>) => void) | null = null;
  readonly onFarWoods: ((woods: FarWoods) => void)[] = [];
  /** pozdní silniční pásy pro už načtenou dlaždici (obnova roads.bin po výpadku) */
  readonly onTileRoads: ((tile: LoadedTile, roads: (RoadGeo | null)[] | null) => void)[] = [];
  /** opožděné zahrady, ploty nebo stromy zahrad už načtené dlaždice */
  readonly onTileExtras: ((tile: LoadedTile) => void)[] = [];
  onTileIprTops?: (tile: LoadedTile, tops: Float32Array) => void;
  /** true = některé dlaždice v okolí se opakovaně nedaří načíst, false = už jsou načtené */
  onTrouble: ((failing: boolean) => void) | null = null;
  /** doplňky cíle přesunu, na které počká `waitForTravel` */
  travelExtra?: (x: number, z: number) => Promise<unknown> | undefined;
  /** worker světa spadl (nebo se vůbec nenačetl): město se dál načítat nebude */
  onFatal: ((message: string) => void) | null = null;
  onStatus: ((state: 'slow' | 'empty' | null) => void) | null = null;
  private placeholders = new Set<string>();
  private fetching = new Map<string, number>();
  private retry = new TileRetry();
  private trouble = false;
  private readonly listeners = new AbortController();
  private resumedAt = -Infinity;
  private farFails = 0;
  version = 0;
  /** dlaždice v dosahu načítání (m od ohniska k obdélníku dlaždice) */
  loadRadius = 850;
  unloadRadius = 1200;
  /** statistiky pro ladění a měření */
  readonly stats = { loaded: 0, unloaded: 0, /** přijaté výměny geometrie IPR (pozdní IPR, detail střech) */ iprUpgrades: 0, workerMs: 0, applyMs: 0, errors: 0, farMs: 0, decodeMs: 0, lodMs: 0, listenerMs: [] as number[], unloadMs: [] as number[], workerStages: {} as Record<string, number> };
  private exists = new Set<string>();
  private requested = new Set<string>();
  private tileLoadId = 0;
  private ready: Extract<FromWorker, { t: 'tile' }>[] = [];
  private worker!: Worker;
  private init: Extract<ToWorker, { t: 'init' }>;
  // BuildingInfo žije déle než zpráva workeru. Funkci proto nevytváříme v apply().
  private readonly streetHeight = (x: number, z: number) => sampleHeight(this.init.terrain, x, z);
  private restarts = new RestartLimit();
  /** splněno, jakmile jsou kóty střech rozhodnuté (načtené, nebo do konce běhu nepoužité) */
  private roofHeights: Promise<void> = Promise.resolve();
  private lodReceived = new Set<string>();
  /** silniční pásy, které dorazily dřív než dlaždice (např. když její zpráva čeká v ready) */
  private pendingRoads = new Map<string, (RoadGeo | null)[] | null>();
  private farTimer = 0;
  private heartbeat = 0;
  private detailId = 0;
  private detailWait = new Map<number, (r: { tex: GroundTex | null; rect: Rect }) => void>();
  /** obrys Čertovky, ve kterém se místo terénu kreslí zdi a dno (canal.ts) */
  readonly canal: Canal | null;
  /** výšky před zvednutím břehů Čertovky (hladiny ploch z mapy) */
  readonly heightBefore: (x: number, z: number) => number;
  private readonly houseGround: (x: number, z: number) => number;
  private readonly dataBaseUrl: URL;
  private readonly readTileCache = new Map<string, Promise<TileData>>();
  private focus = { x: 0, z: 0 };
  private pinnedFocus: { x: number; z: number } | null = null;
  /** detail střech IPR (#886) a poloha ohniska, jak je zná worker */
  private roofView?: { level: RoofDetail; x: number; z: number };
  private roofLevel?: RoofDetail;
  private maxInFlight = 6;
  private lodQueue: Extract<FromWorker, { t: 'lodTiles' }>['list'] = [];
  private iprQueue = new Map<string, Extract<FromWorker, { t: 'iprUpgrade' }>>();
  /** dlaždice, jejichž posluchači ještě neproběhli všichni (next = index dalšího posluchače) */
  private applying: { tile: LoadedTile; next: number; failed?: boolean }[] = [];

  constructor(readonly manifest: WorldManifest, readonly base: BaseData, baseBytes: ArrayBuffer, terrain: TerrainData, dataUrl: string, terrainSha: string | null = null, river: RiverData | null = null, crowd?: CrowdSpot[], roofHeights?: RoofHeightsRequest, tramShapes?: readonly ArrayLike<number>[], parkingStops?: Float32Array) {
    this.dataBaseUrl = new URL(dataUrl, location.href);
    for (const [tx, tz] of manifest.list) this.exists.add(tileKey(tx, tz));
    // Koryto Čertovky: břehy se srovnají dřív, než výšky dostane worker i terén ve scéně.
    this.canal = canalOf(base.water ?? []);
    const raised = this.canal ? raiseBanks(terrain, this.canal, base.water) : null;
    const fitted = groundBeforeBridges.get(terrain) ?? null;
    this.heightBefore = groundBefore(terrain, raised);
    this.houseGround = houseSampler(terrain, this.heightBefore, groundBeforeFit(terrain, fitted));
    this.init = { t: 'init', raised, fitted, dataUrl: new URL(dataUrl, location.href).href, manifest, terrain, base: baseBytes, terrainSha, river, crowdSpots: crowd, roofHeights: roofHeights ? 'wait' : null, tramShapes, parkingStops };
    // Kóty střech stahuje hlavní vlákno jednou; `init` je pak nese i novému workeru po restartu.
    if (roofHeights) this.roofHeights = roofHeights.within(ROOF_HEIGHTS_WAIT_MS).then(heights => {
      this.init.roofHeights = heights;
      this.send({ t: 'roofHeights', heights });
    });
    this.startWorker();
    const { signal } = this.listeners;
    window.addEventListener('online', () => this.retryFailed('online'), { signal });
    // Po probuzení telefonu nebo návratu na kartu událost online přijít nemusí. Co před skrytím selhalo,
    // by jinak čekalo až minutu a hláška o chybějícím okolí by tu visela i s funkční sítí.
    window.addEventListener('pageshow', () => this.retryAround(), { signal });
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.retryAround();
    }, { signal });
  }

  /** odhlásí posluchače stránky */
  dispose(): void { this.listeners.abort(); }

  /**
   * Návrat hráče: nejvýš jednou za 5 s, ať přepínání karet nezahltí server. Worker zprávu dostane vždy,
   * chyby silnic, zahrad a střech hlavní vlákno nevidí.
   */
  retryAround(): void {
    const now = performance.now();
    if (now - this.resumedAt < 5000) return;
    this.resumedAt = now;
    this.retryFailed('resume');
  }

  /** síť je nejspíš zpět: všechny neúspěšné pokusy hned zopakovat */
  private retryFailed(worker: 'online' | 'resume'): void {
    // Nechat zástupnou dlaždici viditelnou, dokud nová odpověď skutečně nedorazí.
    for (const key of this.placeholders) {
      if (this.fetching.has(key) || this.ready.some(m => tileKey(m.tx, m.tz) === key)) continue;
      this.requested.delete(key);
    }
    this.retry.retryNow();
    this.send({ t: worker });
    if (this.farTimer) {
      clearTimeout(this.farTimer);
      this.farTimer = 0;
      this.farFails = 0;
      this.send({ t: 'far', overviewPx: this.farPx });
    }
  }

  private stationFloor?: Float32Array;
  setStationFloor(faces: Float32Array): void {
    this.stationFloor = faces;
    this.send({ t: 'stationFloor', faces });
  }

  private startWorker(): void {
    const w = this.worker = new Worker(new URL('./worldWorker.ts', import.meta.url), { type: 'module' });
    let missed = 0;
    w.onmessage = (e: MessageEvent<FromWorker>) => { missed = 0; this.onMessage(e.data); };
    w.onerror = (e) => { e.preventDefault(); this.restart(e.message); };
    w.onmessageerror = () => this.restart('messageerror');
    this.send(this.init);
    if (this.stationFloor) this.setStationFloor(this.stationFloor);
    for (const tile of this.tiles.values()) if (!this.placeholders.has(tile.key)) this.send({ t: 'restore', data: tile.data });
    if (this.roofView) this.send({ t: 'roofView', ...this.roofView });
    if (this.farRequested && !this.stats.farMs) this.send({ t: 'far', overviewPx: this.farPx });
    this.requestGardens();
    if (this.farLampsWait.length) this.send({ t: 'farLamps' });
    // terminate()/close() neposílají error. Nezapočítávat dobu uspané karty.
    this.heartbeat = window.setInterval(() => {
      if (document.hidden) { missed = 0; return; }
      if (++missed > 6) this.restart('worker neodpovídá');
      else this.send({ t: 'ping' });
    }, 5000);
  }

  private restart(message: string): void {
    reportWorkerAssetFailure('world');
    this.worker.onerror = this.worker.onmessage = this.worker.onmessageerror = null;
    this.worker.terminate();
    clearInterval(this.heartbeat);
    clearTimeout(this.farTimer);
    this.farTimer = 0;
    this.stats.errors++;
    // Třetí pád do pěti minut by ukončil načítání celého města, zahrady za to nestojí.
    if (this.gardensSent && ++this.gardenCrashes >= 2) this.gardens = 'failed';
    this.gardensSent = false;
    for (const cb of this.detailWait.values()) cb({ tex: null, rect: this.bbox });
    this.detailWait.clear();
    this.ready.length = 0;
    this.pendingRoads.clear();
    this.iprQueue.clear();
    this.fetching.clear();
    this.requested = new Set(this.tiles.keys()); // update() znovu vybere chybějící podle aktuální polohy
    if (!this.restarts.allow(performance.now())) {
      for (const fn of this.farLampsWait.splice(0)) fn(null);
      this.onFatal?.(message);
      return;
    }
    console.warn('Obnovuji worker světa:', message);
    this.startWorker();
  }

  get bbox(): Rect { return this.manifest.bbox; }

  private send(m: ToWorker, transfer: Transferable[] = []): void { this.worker.postMessage(m, transfer); }

  /** Drží streaming u cíle přesunu, i když hráč dočasně zůstává na původním místě. */
  pinFocus(x: number, z: number): () => void {
    const focus = { x, z };
    this.pinnedFocus = focus;
    return () => { if (this.pinnedFocus === focus) this.pinnedFocus = null; };
  }

  /** Druhé místo, jehož nejbližší dlaždice zůstanou načtené, i když ohnisko odletí jinam (postava pod dronem). */
  keepAround: { x: number; z: number } | null = null;
  private static readonly KEEP = 120;
  /** Dlaždice je daleko od ohniska a nepatří ani k drženému místu. */
  private outOfReach(tx: number, tz: number, x: number, z: number): boolean {
    const keep = this.keepAround;
    return this.tileRectDist(tx, tz, x, z) > this.unloadRadius
      && !(keep && this.tileRectDist(tx, tz, keep.x, keep.z) <= WorldStream.KEEP);
  }

  /** Nabídka může po zastavení oběhu překreslit pozdě dodaná data. */
  visualRevision = 0;

  private onMessage(m: FromWorker): void {
    if (m.t !== 'pong') this.visualRevision++;
    switch (m.t) {
      case 'tile': {
        this.fetching.delete(tileKey(m.tx, m.tz));
        this.ready.push(m);
        this.stats.workerMs += m.ms;
        for (const [k, v] of Object.entries(m.stages ?? {})) this.stats.workerStages[k] = (this.stats.workerStages[k] ?? 0) + v;
        break;
      }
      case 'tileExtras': {
        const key = tileKey(m.tx, m.tz), tile = this.tiles.get(key);
        const waiting = this.ready.find((r) => tileKey(r.tx, r.tz) === key);
        if (m.ipr) {
          const { loadId, tops } = m.ipr;
          if (waiting?.loadId === loadId) {
            waiting.iprTops = waiting.iprTops ? Float32Array.from([...waiting.iprTops, ...tops]) : tops;
          } else if (tile?.loadId === loadId && !this.placeholders.has(key)) {
            this.onTileIprTops?.(tile, tops);
          }
          break;
        }
        if (waiting) Object.assign(waiting, m.extras);
        else if (tile && !this.placeholders.has(key)) {
          Object.assign(tile.data, m.extras);
          for (const fn of this.onTileExtras) fn(tile);
        }
        break;
      }
      case 'tileError': {
        console.warn(`dlaždice ${m.tx},${m.tz}: ${m.message}`);
        this.stats.errors++;
        const key = tileKey(m.tx, m.tz);
        this.fetching.delete(key);
        if (this.retry.fail(key, performance.now()) && !this.placeholders.has(key)) this.installEmpty(key, m.tx, m.tz);
        this.requested.delete(key);
        break;
      }
      case 'detail': {
        const cb = this.detailWait.get(m.id);
        this.detailWait.delete(m.id);
        if (cb) cb({ tex: m.tex, rect: m.rect });
        else m.tex?.map.close(); // pozdní odpověď po časovém limitu
        break;
      }
      case 'farLamps': for (const fn of this.farLampsWait.splice(0)) fn(m.lamps); break;
      case 'farWoods': for (const fn of this.onFarWoods) fn(m.woods); break;
      case 'overview': if (m.tex) for (const fn of this.onOverview) fn(m.tex, m.rect); break;
      case 'overviewPatch':
        if (m.last) { this.gardens = 'done'; this.gardensSent = false; }
        this.onOverviewPatch?.(m);
        break;
      case 'lodInit': for (const fn of this.onLodInit) fn(m.tiles, m.vertices, m.indices, m.levels); break;
      case 'lodTiles':
        for (const tile of m.list) {
          const key = tileKey(tile.tx, tile.tz);
          if (!this.lodReceived.has(key)) { this.lodReceived.add(key); this.lodQueue.push(tile); }
        }
        break;
      case 'iprUpgrade':
        this.stats.iprUpgrades++;
        this.iprQueue.set(tileKey(m.tx, m.tz), m);
        this.applyIprUpgrades();
        break;
      case 'roads': {
        const key = tileKey(m.tx, m.tz);
        const tile = this.tiles.get(key);
        if (tile) {
          if (tile.render) tile.render.roads = m.roads;
          tile.islands = islandsOf(m.roads);
          for (const fn of this.onTileRoads) {
            try { fn(tile, m.roads); } catch (e) { console.error('onTileRoads', e); }
          }
          break;
        }
        // Dlaždice ještě není vložená: ulož pásy k čekající dlaždici (zpráva tile
        // může být ve frontě ready nebo ještě na cestě). Po odnačtení už nečekáme.
        if (this.requested.has(key) || this.fetching.has(key) || this.ready.some(r => tileKey(r.tx, r.tz) === key)) {
          this.pendingRoads.set(key, m.roads);
        }
        break;
      }
      case 'farDone':
        clearTimeout(this.farTimer);
        this.farTimer = 0;
        this.farFails = 0;
        this.stats.farMs = m.ms;
        this.requestGardens();
        break;
      case 'farError':
        console.warn(`vzdálené město: ${m.message}`);
        this.stats.errors++;
        clearTimeout(this.farTimer);
        this.farTimer = window.setTimeout(() => {
          this.farTimer = 0;
          this.send({ t: 'far', overviewPx: this.farPx });
        }, retryDelay(++this.farFails));
        break;
      case 'error': this.restart(m.message); break;
    }
  }

  private tileRectDist(tx: number, tz: number, x: number, z: number): number {
    const T = this.manifest.tileSize;
    const dx = Math.max(tx * T - x, 0, x - (tx + 1) * T);
    const dz = Math.max(tz * T - z, 0, z - (tz + 1) * T);
    return Math.hypot(dx, dz);
  }

  /** dlaždice, které mají být načtené kolem bodu (seřazené od nejbližší) */
  wantedAround(x: number, z: number, r = this.loadRadius): [number, number][] {
    const T = this.manifest.tileSize;
    const out: [number, number, number][] = [];
    // Do vzdálenosti ≤ r patří i dlaždice, které se kruhu dotknou pravou či dolní hranou.
    for (let tz = Math.ceil((z - r) / T) - 1; tz <= Math.floor((z + r) / T); tz++)
      for (let tx = Math.ceil((x - r) / T) - 1; tx <= Math.floor((x + r) / T); tx++) {
        if (!this.exists.has(tileKey(tx, tz))) continue;
        const d = this.tileRectDist(tx, tz, x, z);
        if (d <= r) out.push([tx, tz, d]);
      }
    return out.sort((a, b) => a[2] - b[2]).map(([tx, tz]) => [tx, tz]);
  }

  /** Detail střech IPR (#886, world/roofDetail.ts): worker podle něj přestaví dotčené dlaždice. */
  set roofDetail(level: RoofDetail) {
    this.roofLevel = level;
    this.sendRoofView();
  }

  private sendRoofView(): void {
    if (!this.roofLevel) return;
    const { x, z } = this.focus, v = this.roofView;
    // Po 25 m: hystereze vzdáleností je 150 m a víc, častější zprávy by worker jen procházel.
    if (v && v.level === this.roofLevel && Math.hypot(v.x - x, v.z - z) < 25) return;
    this.roofView = { level: this.roofLevel, x, z };
    this.send({ t: 'roofView', ...this.roofView });
  }

  /** Dokud se dlaždice těchto okruhů stahují, žádá jen je a zpracuje je první; vrací funkci, která zruší přednost jen tohoto volání. */
  prioritize(areas: readonly LandmarkArea[]): () => void {
    const keys = new Set(areas.flatMap((a) => this.wantedAround(a.x, a.z, a.radius).map(([tx, tz]) => tileKey(tx, tz))));
    this.priorities.add(keys);
    return () => { this.priorities.delete(keys); };
  }

  /**
   * Každý snímek: vyžádá chybějící dlaždice v okolí ohniska, uvolní vzdálené a zpracuje hotové
   * dlaždice z workeru (max. `budgetMs`, alespoň jednu).
   */
  update(fx: number, fz: number, budgetMs = 4): number {
    if (this.pinnedFocus) { fx = this.pinnedFocus.x; fz = this.pinnedFocus.z; }
    this.focus.x = fx; this.focus.z = fz;
    // Před požadavky na dlaždice: nové LOD0 už podle aktuální polohy.
    this.sendRoofView();
    let inFlight = this.fetching.size;
    const now = performance.now();
    const wanted = this.wantedAround(fx, fz);
    if (this.keepAround) for (const tile of this.wantedAround(this.keepAround.x, this.keepAround.z, WorldStream.KEEP))
      if (!wanted.some(([x, z]) => x === tile[0] && z === tile[1])) wanted.push(tile);
    if (this.retry.size) {
      const need = new Set(wanted.map(([tx, tz]) => tileKey(tx, tz)));
      // Chybná náhrada může krátce ležet mimo dosah načítání, ale ještě být
      // držena ve streamu; při návratu hráče musí mít naplánovaný další pokus.
      this.retry.keep((k) => need.has(k) || this.placeholders.has(k));
    }
    const empty = this.placeholders.size > 0 && wanted.some(([x, z]) => this.placeholders.has(tileKey(x, z)));
    // Jen dlaždice, které hráč potřebuje: selhaná náhrada za dosahem načítání se neopakuje
    // a oznámení o obnovení by zdržela. Po prvním oznámení stačí k jeho držení jeden neúspěch.
    const failing = empty || (this.retry.size > 0 && wanted.some(([x, z]) => {
      const fails = this.retry.fails(tileKey(x, z));
      return fails !== undefined && (this.trouble || fails >= 2);
    }));
    if (failing !== this.trouble) { this.trouble = failing; this.onTrouble?.(failing); }
    let slow = false;
    for (const at of this.fetching.values()) if (now - at >= 1500) { slow = true; break; }
    this.onStatus?.(empty ? 'empty' : slow ? 'slow' : null);
    const urgent = (tx: number, tz: number) => {
      for (const keys of this.priorities) if (keys.has(tileKey(tx, tz))) return 1;
      return 0;
    };
    // Dokud se přednostní dlaždice stahuje, jiné se nežádají: worker je zpracovává v pořadí, v jakém se stáhnou.
    // Ta, která čeká na další pokus, nikoho nezdržuje. Okolí současného ohniska (i cizího přesunu) a dronem
    // opuštěné postavy se žádá vždy.
    const only = this.priorities.size > 0 && wanted.some(([tx, tz]) => urgent(tx, tz)
      && !this.tiles.has(tileKey(tx, tz)) && !this.retry.waiting(tileKey(tx, tz), now));
    if (this.priorities.size) wanted.sort((a, b) => urgent(...b) - urgent(...a));
    const keep = this.keepAround;
    const needed = (tx: number, tz: number) => urgent(tx, tz) || this.tileRectDist(tx, tz, fx, fz) <= WorldStream.KEEP
      || (!!keep && this.tileRectDist(tx, tz, keep.x, keep.z) <= WorldStream.KEEP);
    for (const [tx, tz] of wanted) {
      if (inFlight >= this.maxInFlight) break;
      if (only && !needed(tx, tz)) continue;
      const k = tileKey(tx, tz);
      // requested označuje i už nainstalované dlaždice. Prázdná náhrada se
      // znovu žádá až po prodlevě, aniž bychom ji během přenosu odstranili.
      if (this.placeholders.has(k) && !this.retry.waiting(k, now)
        && !this.fetching.has(k) && !this.ready.some(m => tileKey(m.tx, m.tz) === k)) this.requested.delete(k);
      if (this.fetching.has(k) || this.ready.some(m => tileKey(m.tx, m.tz) === k)) continue;
      if (this.requested.has(k) || this.retry.waiting(k, now)) continue;
      this.fetching.set(k, now);
      this.requested.add(k);
      this.send({ t: 'tile', tx, tz, loadId: ++this.tileLoadId });
      inFlight++;
    }
    // uvolnění
    for (const t of [...this.tiles.values()]) {
      if (this.outOfReach(t.tx, t.tz, fx, fz)) this.unload(t);
    }
    // zpracování hotových (nejbližší první): po krocích (dekódování, jednotlivé posluchače) v rozpočtu snímku;
    // celá dlaždice najednou stála ~15 ms CPU a za jízdy / letu to byl vynechaný snímek
    const t0 = performance.now();
    let applied = 0, steps = 0;
    // bere se od konce: přednostní dlaždice nakonec, jinak od nejbližší
    if (this.ready.length > 1) this.ready.sort((a, b) => urgent(a.tx, a.tz) - urgent(b.tx, b.tz) || this.tileRectDist(b.tx, b.tz, fx, fz) - this.tileRectDist(a.tx, a.tz, fx, fz));
    while (steps === 0 || performance.now() - t0 < budgetMs) {
      if (this.applying.length) { this.applyStep(this.applying[0]); steps++; continue; }
      if (!this.ready.length) break;
      const m = this.ready.pop()!;
      const k = tileKey(m.tx, m.tz);
      if (!this.requested.has(k) || (this.tiles.has(k) && !this.placeholders.has(k))) { this.pendingRoads.delete(k); continue; } // mezitím zrušeno
      if (this.outOfReach(m.tx, m.tz, fx, fz)) { this.requested.delete(k); this.pendingRoads.delete(k); this.send({ t: 'drop', tx: m.tx, tz: m.tz }); continue; }
      try { this.apply(m); }
      catch (error) {
        this.pendingRoads.delete(k);
        this.send({ t: 'drop', tx: m.tx, tz: m.tz });
        this.onMessage({ t: 'tileError', tx: m.tx, tz: m.tz, message: String(error) });
        steps++;
        continue;
      }
      applied++;
      steps++;
    }
    if (steps) this.visualRevision++;
    // LOD1 dlaždice ve zbytku rozpočtu (alespoň jedna za snímek)
    this.pumpLod(budgetMs - (performance.now() - t0));
    this.stats.applyMs += performance.now() - t0;
    return applied;
  }

  /**
   * Složí LOD1 dlaždice z fronty (kopírování do BatchedMesh, ~0,5–1 ms na dlaždici): alespoň jednu, nejvýš 12,
   * dokud nevyprší `budgetMs`. Dvanáct najednou stálo ve Firefoxu 3–11 ms snímku (#139).
   */
  pumpLod(budgetMs: number): number {
    const tl = performance.now();
    let k = 0;
    while (this.lodQueue.length && k < 12 && (k === 0 || performance.now() - tl < budgetMs)) {
      const l = this.lodQueue.shift()!;
      for (const fn of this.onLodTile) fn(l.tx, l.tz, l.geo, l.far, l.reserveIpr);
      k++;
    }
    if (k) this.visualRevision++;
    this.applyIprUpgrades(tl + budgetMs);
    this.stats.lodMs += performance.now() - tl;
    return k;
  }

  /** vzdálené LOD1 bloky jsou všechny složené (worker je postavil a fronta je prázdná) */
  get lodDone(): boolean { return this.stats.farMs > 0 && !this.lodQueue.length; }

  /** Nabídka na opakovaný pokus nečeká, worker jej dál provede na pozadí. */
  get lodFailed(): boolean { return this.farFails > 0; }

  // Po poslední dlaždici LOD může být připraveno víc výměn současně.
  // Využij jen zbytek streamBudget, vždy ale potvrď aspoň jednu hotovou
  // výměnu (včetně případné druhé poloviny střechy), aby worker nestál.
  private applyIprUpgrades(deadline = -Infinity): void {
    for (const [key, { near, lod, mate }] of this.iprQueue) {
      if ((lod || mate?.lod) && this.lodQueue.length) continue;
      // Zpráva s původní LOD0 je ve frontě před výměnou. Nečekat na nový
      // požadavek po odchodu – jeho dokončení už čeká na naše potvrzení.
      const waiting = (k: string) => this.ready.some(m => tileKey(m.tx, m.tz) === k) || this.applying.some(a => a.tile.key === k);
      const other = mate && tileKey(mate.tx, mate.tz);
      if ((near && waiting(key)) || (other && mate?.near && waiting(other))) continue;
      this.iprQueue.delete(key);
      this.visualRevision++;
      const local = this.tiles.has(key) && !this.placeholders.has(key) ? near : undefined;
      let ok = true;
      try {
        if (local || lod) {
          if (!this.onIprUpgrade) throw new Error('Chybí příjemce geometrie.');
          if (mate && other) {
            const loaded = this.tiles.has(other) && !this.placeholders.has(other);
            this.onIprUpgrade(key, local, lod, { ...mate, near: loaded ? mate.near : undefined });
          } else this.onIprUpgrade(key, local, lod);
        }
      } catch (error) {
        ok = false;
        console.warn(`Obnova IPR ${key} se nezdařila:`, error);
      }
      this.send({ t: 'iprApplied', key, ok });
      if (performance.now() >= deadline) break;
    }
  }

  /** Stejné výšky, jaké dostal worker: dlaždici poslal až po rozhodnutí o kótách. */
  private withRoofHeights(data: TileData): TileData {
    const { roofHeights, terrain } = this.init;
    if (roofHeights && roofHeights !== 'wait') applyRoofHeights(data.buildings, roofHeights as RoofHeights, terrain.waterLevelAsl, this.houseGround);
    setCanopyHeights(data.buildings);
    return data;
  }

  private apply(m: Extract<FromWorker, { t: 'tile' }>): void {
    const T = this.manifest.tileSize;
    const key = tileKey(m.tx, m.tz);
    const fallback = this.tiles.get(key);
    const td = performance.now();
    const data = this.withRoofHeights(decodeTile(m.bytes));
    fitLetnaTile(data); fitNarrowTile(data); fitRingTile(data);
    fitKnownBuildings(data.buildings);
    data.rails = curveTracks(data.rails); // stejné osy jako trať z workeru: podle nich vede trolej a jede tramvaj
    // mobiliář už umístil worker, který zná i koleje sousedních dlaždic (nezávisí na pořadí načítání)
    data.furn = m.furn ?? clearRailway(separateBenches(squareFurniture(data)), data.rails);
    if (m.greenPaths?.length) { const green = new Set(m.greenPaths); for (const r of data.roads) if (green.has(r.id)) r.green = 1; }
    // The worker has already aligned and filtered mapped parking; all consumers share this list.
    // Older synthetic worker messages retain the previous compatibility alignment.
    data.parkingMapped = m.parkingMapped ?? !!data.cars?.length;
    if (m.cars) data.cars = m.cars;
    else if (m.tz === -2 && (m.tx === 3 || m.tx === 4) && data.cars) alignKrizikovaSlots(data.cars);
    if (m.tx===-1 && m.tz===5 && data.cars) data.cars=withoutTunnelParking(data.cars);
    if (data.cars) data.cars = withoutStationGates(data.cars);
    data.parkingBase = data.cars;
    data.gardens = m.gardens;
    data.fences = m.fences;
    data.gardenTrees = m.gardenTrees;
    this.stats.decodeMs += performance.now() - td;
    const infos: BuildingInfo[] = data.buildings.map((rec, i) => ({ rec, base: m.infos[i * 2], top: m.infos[i * 2 + 1], streetHeight: this.streetHeight }));
    // podloubí spočítal worker spolu s geometrií (stejné úseky pro kolize)
    for (const i of m.flats ?? []) infos[i].flatTop = true;
    const tops = m.iprTops;
    if (tops) for (let k = 0; k < tops.length; k += 2) infos[tops[k]].collisionTop = tops[k + 1];
    const strips = m.ledges;
    if (strips) for (let i = 0; i < strips.length; i += 10)
      (infos[strips[i]].ledges ??= []).push({ y: strips[i+1], p: strips.subarray(i+2, i+10) });
    unpackArcades(infos, m.arcades);
    for (const [i, passage] of m.passages ?? []) infos[i].passage = passage;
    for (const [i, posts] of m.canopies ?? []) infos[i].canopyPosts = posts;
    const unpackFronts = (values?: Float32Array, runs = false): ShopFront[] => {
      const fronts: ShopFront[] = [];
      if (values) for (let k = 0; k < values.length; k += runs ? 9 : 6) {
        fronts.push({ ax: values[k], az: values[k + 1], bx: values[k + 2], bz: values[k + 3], nx: values[k + 4], nz: values[k + 5], ...(runs && { start: values[k + 6], run: values[k + 7], rooms: values[k + 8] }) });
      }
      return fronts;
    };
    const shops = unpackFronts(m.shops, true), shutters = unpackFronts(m.shutters);
    const tile: LoadedTile = {
      key, tx: m.tx, tz: m.tz, loadId: m.loadId, awaitsIprTops: m.awaitsIprTops,
      rect: { minX: m.tx * T, minZ: m.tz * T, maxX: (m.tx + 1) * T, maxZ: (m.tz + 1) * T },
      data, infos, roofFaces: m.roofFaces, roofIndex: m.roofIndex, shops, shutters, doorFronts: m.doorFronts, signs: m.signs, houseNumbers: m.houseNumbers, islands: islandsOf(m.roads), render: { geo: m.geo, trees: m.trees, roads: m.roads },
    };
    if (this.pendingRoads.has(key)) {
      if (tile.render) tile.render.roads = this.pendingRoads.get(key)!;
      tile.islands = islandsOf(this.pendingRoads.get(key));
      this.pendingRoads.delete(key);
    }
    if (fallback && this.placeholders.has(key)) this.unload(fallback, false, false);
    // až po uvolnění nouzové náhrady, to totiž maže koleje pod stejným klíčem
    this.tramClear?.addTile(key, data.rails);
    this.install(tile);
  }

  private installEmpty(key: string, tx: number, tz: number): void {
    const T = this.manifest.tileSize, empty = new Float32Array();
    this.placeholders.add(key);
    this.install({ key, tx, tz, rect: { minX: tx * T, minZ: tz * T, maxX: (tx + 1) * T, maxZ: (tz + 1) * T },
      data: { tx, tz, buildings: [], areas: [], roads: [], pois: [], rails: [], trees: empty, treeInfo: empty, hedges: empty }, infos: [], shops: [] });
  }

  private install(tile: LoadedTile): void {
    if (tile.tx === 11 && tile.tz === 5 && tile.data.furn) placeStationShelter(tile.data.furn);
    if (tile.tx === -2 && tile.tz === 2 && tile.data.furn) placeQuayRecycling(tile.data.furn);
    if (tile.tx === -2 && tile.tz === 2) placeQuayPath(tile.data.roads);
    this.tiles.set(tile.key, tile);
    this.version++;
    this.stats.loaded++;
    this.compat = null;
    this.applying.push({ tile, next: 0 });
  }

  /** zavolá dalšího posluchače rozpracované dlaždice (po posledním se zahodí geometrie pro vykreslení) */
  private applyStep(a: { tile: LoadedTile; next: number; failed?: boolean }, unloading = false): void {
    const i = a.next++;
    const fn = this.onTileLoaded[i];
    if (fn) {
      const t0 = performance.now();
      try { fn(a.tile); } catch (e) {
        if (this.requiredListeners.has(fn)) a.failed = true;
        console.error('onTileLoaded', e);
      }
      this.stats.listenerMs[i] = (this.stats.listenerMs[i] ?? 0) + performance.now() - t0;
    }
    if (a.next >= this.onTileLoaded.length) {
      this.applying.splice(this.applying.indexOf(a), 1);
      delete a.tile.render;
      // Úspěch až po instalaci kolizí. Při chybě dokončíme posluchače kvůli párovému úklidu.
      const { key, tx, tz } = a.tile;
      if (unloading || this.placeholders.has(key)) return;
      if (a.failed) {
        this.unload(a.tile);
        this.onMessage({ t: 'tileError', tx, tz, message: 'selhala instalace dlaždice' });
      } else this.retry.ok(key);
    }
  }

  /** počet dlaždic, jejichž posluchači ještě neproběhli všichni */
  get pendingApply(): number { return this.applying.length; }

  private unload(t: LoadedTile, dropWorker = true, clearRequest = true): void {
    // rozpracovaná dlaždice: nejdřív dokončit posluchače (odebírání předpokládá, že přidání proběhlo celé)
    const a = this.applying.find((x) => x.tile === t);
    if (a) while (this.applying.includes(a)) this.applyStep(a, true);
    this.onTileUnloaded.forEach((fn, i) => {
      const t0 = performance.now();
      try { fn(t); } catch (e) { console.error('onTileUnloaded', e); }
      this.stats.unloadMs[i] = (this.stats.unloadMs[i] ?? 0) + performance.now() - t0;
    });
    this.placeholders.delete(t.key);
    this.pendingRoads.delete(t.key);
    this.tiles.delete(t.key);
    this.tramClear?.removeTile(t.key);
    if (clearRequest) this.requested.delete(t.key);
    if (dropWorker) this.send({ t: 'drop', tx: t.tx, tz: t.tz });
    this.version++;
    this.stats.unloaded++;
    this.compat = null;
  }

  /** Pro měření nestačí nouzová náhrada, na rozdíl od startu hry a isAreaLoaded.
   * Dálkové bloky a posluchači musí doběhnout i pro dlaždice mimo měřený okruh. */
  measurementStatus(x: number, z: number, r: number) {
    const tiles: string[] = [], missing: string[] = [], placeholders: string[] = [];
    for (const [tx, tz] of this.wantedAround(x, z, r)) {
      const key = tileKey(tx, tz);
      if (this.placeholders.has(key)) placeholders.push(key);
      else if (!this.tiles.has(key)) missing.push(key);
      else tiles.push(key);
    }
    return {
      ready: !missing.length && !placeholders.length && this.lodDone && !this.pendingApply,
      tiles, missing, placeholders, far: this.stats.farMs > 0, lodPending: this.lodPending, pendingApply: this.pendingApply,
    };
  }

  /** true, když jsou načtené všechny existující dlaždice v okruhu r kolem bodu */
  isAreaLoaded(x: number, z: number, r: number): boolean {
    for (const [tx, tz] of this.wantedAround(x, z, r)) if (!this.tiles.has(tileKey(tx, tz))) return false;
    return true;
  }

  /** Je v bodě podrobné město? Území určuje seznam dlaždic, `bbox` je jen jeho obálka (#1404). */
  has(x: number, z: number): boolean {
    const b = this.bbox, size = this.manifest.tileSize;
    return x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && this.exists.has(tileKey(Math.floor(x / size), Math.floor(z / size)));
  }

  /** Bezpečný přesun vyžaduje skutečné dlaždice a již nainstalované kolize. */
  travelReady(x: number, z: number, radius = 45): boolean {
    const wanted = this.wantedAround(x, z, radius);
    const size = this.manifest.tileSize;
    return this.exists.has(tileKey(Math.floor(x / size), Math.floor(z / size))) && wanted.every(([a,b]) => {
      const key = tileKey(a,b);
      return this.tiles.has(key) && !this.placeholders.has(key) && !this.applying.some(a => a.tile.key === key);
    });
  }

  /** Nouzová náhrada nebo neexistující cílová dlaždice není bezpečná pro přesun. */
  travelFailed(x: number, z: number, radius = 45): boolean {
    const size = this.manifest.tileSize;
    if (!this.exists.has(tileKey(Math.floor(x / size), Math.floor(z / size)))) return true;
    return this.wantedAround(x, z, radius).some(([tx, tz]) => this.placeholders.has(tileKey(tx, tz)));
  }

  /** počet chybějících dlaždic v okruhu (pro průběh načítání) */
  missingAround(x: number, z: number, r = this.loadRadius): { missing: number; total: number } {
    const w = this.wantedAround(x, z, r);
    let missing = 0;
    for (const [tx, tz] of w) if (!this.tiles.has(tileKey(tx, tz))) missing++;
    return { missing, total: w.length };
  }

  forEachTile(fn: TileListener): void { for (const t of this.tiles.values()) fn(t); }

  tilesNear(x: number, z: number, r: number): LoadedTile[] {
    const out: LoadedTile[] = [];
    for (const t of this.tiles.values()) if (this.tileRectDist(t.tx, t.tz, x, z) <= r) out.push(t);
    return out;
  }

  /** Loads remote exhibition data without adding the tiles to the rendered city. */
  async loadTileDataAround(x: number, z: number, radius: number): Promise<TileData[]> {
    const wanted = this.manifest.list
      .filter(([tx, tz]) => this.tileRectDist(tx, tz, x, z) <= radius)
      .map(([tx, tz]) => this.readTileData(tx, tz));
    return Promise.all(wanted);
  }

  private readTileData(tx: number, tz: number): Promise<TileData> {
    const key = tileKey(tx, tz);
    const loaded = this.tiles.get(key);
    if (loaded) return Promise.resolve(loaded.data);
    let pending = this.readTileCache.get(key);
    if (!pending) {
      const url = new URL(`world/${tileFile(tx, tz)}`, this.dataBaseUrl);
      pending = fetchIdleBytes(url.href, {
        idleMs: MUSEUM_TILE_IDLE_MS,
        label: `Museum source tile ${key}`,
        cache: tileCacheMode(this.dataBaseUrl.href),
      }).then((response) => {
        if (!response.ok || !response.bytes) throw new Error(`Museum source tile ${key} failed to load (HTTP ${response.status}).`);
        return response.bytes;
      }).then(unpackWorld).then(async (bytes) => {
        await this.roofHeights;
        const tile = decodeTile(bytes);
        fitLetnaTile(tile); fitNarrowTile(tile); fitRingTile(tile);
        fitKnownBuildings(tile.buildings);
        tile.rails = curveTracks(tile.rails);
        if (tile.tx !== tx || tile.tz !== tz) throw new Error(`Museum source tile ${key} contains tile ${tile.tx},${tile.tz}.`);
        return this.withRoofHeights(tile);
      }).catch((error: unknown) => {
        this.readTileCache.delete(key);
        throw error;
      });
      this.readTileCache.set(key, pending);
    }
    return pending;
  }

  /** namaluje (ve workeru) detailní texturu země pro obdélník z načtených dlaždic */
  paintDetail(rect: Rect, px: number): Promise<{ tex: GroundTex | null; rect: Rect }> {
    const id = ++this.detailId;
    return new Promise((res) => {
      const timer = window.setTimeout(() => {
        this.detailWait.delete(id);
        res({ tex: null, rect });
      }, 15000);
      this.detailWait.set(id, (reply) => { clearTimeout(timer); res(reply); });
      this.send({ t: 'detail', id, rect, px });
    });
  }

  /** spustí načtení vzdáleného LOD (zjednodušené budovy celého města) a přehledové textury */
  loadFar(overviewPx = 4096): void {
    if (this.farRequested) return;
    this.farRequested = true;
    this.farPx = overviewPx;
    this.send({ t: 'far', overviewPx });
  }
  private farLampsWait: ((lamps: Float32Array | null) => void)[] = [];
  /** polohy lamp ulic celého města (Ultra); obnovený worker dostane žádost znovu */
  loadFarLamps(): Promise<Float32Array> {
    return new Promise((resolve, reject) => {
      this.farLampsWait.push((lamps) => { if (lamps) resolve(lamps); else reject(new Error('přehled města se nestáhl')); });
      if (this.farLampsWait.length === 1) this.send({ t: 'farLamps' });
    });
  }
  /** Zahrady do přehledové textury: až po startu hry, aby se stahováním nezdržel. */
  loadGardens(): void {
    if (this.gardens) return;
    this.gardens = 'wanted';
    this.requestGardens();
  }
  /** worker je dostane po přehledu města, po obnově znovu */
  private requestGardens(): void {
    if (this.gardens !== 'wanted' || !this.stats.farMs || this.gardensSent) return;
    this.gardensSent = true;
    this.send({ t: 'gardens', overviewPx: this.farPx });
  }
  /** `failed` = worker při malování dvakrát spadl, zem z výšky zůstane bez zahrad */
  gardens: 'wanted' | 'done' | 'failed' | null = null;
  /** worker právě stahuje nebo maluje zahrady */
  private gardensSent = false;
  private gardenCrashes = 0;
  private farPx = 4096;
  private farRequested = false;
  /** LOD1 dlaždice čekající na zařazení do BatchedMesh */
  get lodPending(): number { return this.lodQueue.length; }

  // ---------- kompatibilita: plochá pole z právě načtených dlaždic ----------
  private compat: { roads: RoadRec[]; rails: RailRec[]; pois: PoiRec[]; areas: AreaRec[]; buildings: BuildingRec[] } | null = null;
  private flat() {
    if (!this.compat) {
      const c = { roads: [] as RoadRec[], rails: [] as RailRec[], pois: [] as PoiRec[], areas: [] as AreaRec[], buildings: [] as BuildingRec[] };
      for (const t of this.tiles.values()) {
        c.roads.push(...t.data.roads); c.rails.push(...t.data.rails); c.pois.push(...t.data.pois);
        c.areas.push(...t.data.areas); c.buildings.push(...t.data.buildings);
      }
      c.areas.push(...this.base.water);
      this.compat = c;
    }
    return this.compat;
  }
  /** silnice načtených dlaždic (kusy po dlaždicích); pro práci po dlaždicích použij onTileLoaded */
  get roads(): RoadRec[] { return this.flat().roads; }
  get rails(): RailRec[] { return this.flat().rails; }
  get pois(): PoiRec[] { return this.flat().pois; }
  /** plochy načtených dlaždic + celé vodní plochy */
  get areas(): AreaRec[] { return this.flat().areas; }
  get buildings(): BuildingRec[] { return this.flat().buildings; }
}
