import { RB_BUILD_MS } from '../core/workBudget';
import { reportWorkerAssetFailure } from '../core/workerAssetFailure';
import * as THREE from 'three';
import { releaseAfterUpload } from '../render/releaseBatch';
import type { TerrainData } from '../data/types';
import type { RBGeo } from './regionBuildingGeometry';
import type { RBFar, RBWorkerMsg, RBWorkerReq } from './regionBuildingsWorker';
import { retryDelay } from './tileRetry';
import { REGION_FETCH_TIMEOUT_MS } from './fetchTimeout';

/** vzdálenosti přepínání LOD (m, od kamery k obdélníku dlaždice včetně výšky nad střechami) */
export const RB_LOD0 = 1300;
export const RB_LOD1 = 4500;
/** LOD2 do tohoto dohledu (dál a za mlhou nic) */
export const RB_FAR = 26000;

/** LOD podle vzdálenosti s hysterezí: 0, 1, 2, nebo -1 (skrýt) */
export function pickLod(d: number, prev: number, fogFar: number, lod0 = RB_LOD0, lod1 = RB_LOD1): number {
  const hy = 80;
  const far = Math.min(RB_FAR, fogFar);
  if (d < lod0 - (prev === 0 ? -hy : hy)) return 0;
  if (d < lod1 - (prev === 1 || prev === 0 ? -hy : hy)) return 1;
  if (d < far) return 2;
  return -1;
}

/** nejvýš vrcholů v jedné dávce vzdálené zástavby: ~4 MB bufferů, nahrání na GPU ~4 ms (UHD 630) */
export const RB_CHUNK_VERTS = 1 << 17;

/**
 * Rozdělí dlaždice na prostorově souvislé skupiny s nejvýš `maxW` vrcholů (k-d dělení podle delší osy ve váženém
 * mediánu). Dlaždice s nulovou vahou vynechá, dlaždice nad limitem zůstane ve skupině sama.
 */
export function splitChunks(items: { x: number; z: number; w: number }[], maxW: number): number[][] {
  const out: number[][] = [];
  const rec = (ids: number[]): void => {
    let sum = 0, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const i of ids) {
      const it = items[i];
      sum += it.w;
      minX = Math.min(minX, it.x); maxX = Math.max(maxX, it.x); minZ = Math.min(minZ, it.z); maxZ = Math.max(maxZ, it.z);
    }
    if (sum <= maxW || ids.length <= 1) { out.push(ids); return; }
    const byX = maxX - minX >= maxZ - minZ;
    ids.sort((a, b) => (byX ? items[a].x - items[b].x : items[a].z - items[b].z));
    let acc = 0, k = 0;
    for (; k < ids.length - 2; k++) { acc += items[ids[k]].w; if (acc >= sum / 2) break; }
    rec(ids.slice(0, k + 1));
    rec(ids.slice(k + 1));
  };
  const ids = items.map((_, i) => i).filter((i) => items[i].w > 0);
  if (ids.length) rec(ids);
  return out;
}

interface Tile {
  minX: number; minZ: number; maxX: number; maxZ: number; top: number;
  far: [number, number]; // instance LOD1 a LOD2 v dávce `chunk` (−1 = nic)
  chunk: number;
  lod: number;
  mesh: THREE.Mesh | null;
  pending: boolean;
}

type FarRange = RBFar['ranges'][number];

/** rozpracované dávky vzdálené zástavby: geometrie se kopírují po částech přes více snímků */
interface FarBuild {
  f: RBFar;
  /** rozsahy (indexy do f.ranges) po dávkách */
  chunks: number[][];
  ci: number;
  ri: number;
  cur: THREE.BatchedMesh | null;
  t0: number;
  frames: number;
}

/**
 * Budovy okolí Prahy (mimo herní oblast a areál letiště) z buildings.bin: LOD0 jako mesh na dlaždici 1 km
 * se shaderem oken budov města (staví worker na vyžádání), LOD1 a LOD2 v prostorových dávkách BatchedMesh
 * (1 draw call na dávku s viditelnou instancí, culling po instancích). Načítá se až s okolím.
 *
 * Dávky vznikají po částech přes více snímků (kopírování ~3 ms na snímek, jedna nová dávka a její nahrání na GPU
 * ~4 MB na snímek) a vrstva se zviditelní, až jsou nahrané všechny (#39): naráz to byl zásek ~170 ms při prvním
 * letu (kopírování 2 600 geometrií a nahrání 63 MB bufferů v jednom snímku).
 */
export class RegionBuildings {
  readonly group = new THREE.Group();
  state: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
  /** ms = stavba ve workeru, buildMs / buildFrames = dávky na hlavním vlákně (od zprávy workeru po zviditelnění) */
  readonly stats = { buildings: 0, tiles: 0, ms: 0, farTris: 0, lod0Tiles: 0, chunks: 0, buildMs: 0, buildFrames: 0 };
  private tiles: Tile[] = [];
  private far: THREE.BatchedMesh[] = [];
  /** viditelné instance po dávkách: dávka bez nich je skrytá (BatchedMesh jinak každý snímek prochází culling
   *  všech instancí a nahrává texturu nepřímých indexů) */
  private farShown: number[] = [];
  private build: FarBuild | null = null;
  private worker: Worker | null = null;
  private inflight = 0;
  private url = '';
  private city: TerrainData | null = null;
  private region: TerrainData | null = null;
  private fails = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private loadTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly onOnline = () => this.retryNow();

  constructor(private lod0Material: THREE.Material, private farMat: THREE.MeshStandardMaterial) {
    this.group.name = 'region-buildings';
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('online', this.onOnline);
    }
  }

  /** Po výpadku síť/fetch selhal: zkusit znovu hned, jinak po retryDelay(fails). */
  retryNow(): void {
    if (this.state === 'idle' || this.state === 'ready') return;
    if (this.state === 'loading' && (this.tiles.length || this.far.length || this.build)) return;
    this.clearRetry();
    this.fails = 0;
    this.start();
  }

  load(url: string, city: TerrainData, region: TerrainData): void {
    if (this.state === 'loading' || this.state === 'ready') return;
    this.url = url;
    this.city = city;
    this.region = region;
    this.clearRetry();
    this.fails = 0;
    this.start();
  }

  private clearRetry(): void {
    if (this.retryTimer === undefined) return;
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
  }

  private clearLoadTimer(): void {
    if (this.loadTimer === undefined) return;
    clearTimeout(this.loadTimer);
    this.loadTimer = undefined;
  }

  /** Lhůta se měří od poslední zprávy workeru (hlavičky nebo kusu těla při stahování). */
  private armLoadTimer(w: Worker): void {
    this.clearLoadTimer();
    this.loadTimer = setTimeout(() => { if (this.worker === w) this.fail('Vypršel čas na načtení budov okolí'); }, REGION_FETCH_TIMEOUT_MS);
  }

  private scheduleRetry(): void {
    if (this.retryTimer !== undefined || this.state !== 'error') return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      if (this.state === 'error') this.start();
    }, retryDelay(++this.fails));
  }

  private clearGeometry(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const t of this.tiles) this.dropMesh(t);
    for (const bm of this.far) { this.group.remove(bm); bm.dispose(); }
    this.build?.cur?.dispose();
    this.build = null;
    this.tiles = [];
    this.far = [];
    this.farShown = [];
    this.inflight = 0;
  }

  private fail(message: string): void {
    if (this.state === 'error') return;
    reportWorkerAssetFailure('region-buildings');
    this.clearLoadTimer();
    this.clearGeometry();
    this.state = 'error';
    console.error('budovy okolí:', message);
    this.scheduleRetry();
  }

  private start(): void {
    if (!this.city || !this.region) return;
    this.clearLoadTimer();
    this.clearRetry();
    this.clearGeometry();
    this.state = 'loading';
    let w: Worker;
    try {
      w = new Worker(new URL('./regionBuildingsWorker.ts', import.meta.url), { type: 'module' });
    } catch (e) {
      this.fail((e as Error).message);
      return;
    }
    this.worker = w;
    this.armLoadTimer(w);
    w.onmessage = (e: MessageEvent<RBWorkerMsg>) => {
      if (this.worker !== w) return;
      const m = e.data;
      if (m.t === 'progress') {
        if (this.state === 'loading') this.armLoadTimer(w);
        return;
      }
      if (m.t === 'ready') {
        this.clearLoadTimer();
        this.fails = 0;
        this.clearRetry();
        this.onReady(m);
      } else if (m.t === 'tile') this.onTile(m.tile, m.geo);
      else this.fail(m.message);
    };
    w.onerror = (e) => { if (this.worker === w) this.fail(e.message || 'chyba workeru budov okolí'); };
    w.onmessageerror = () => { if (this.worker === w) this.fail('Nečitelná odpověď workeru budov okolí'); };
    const req: RBWorkerReq = { t: 'init', url: new URL(this.url, location.href).href, city: this.city, region: this.region };
    w.postMessage(req);
  }

  private onReady(m: Extract<RBWorkerMsg, { t: 'ready' }>): void {
    const f = m.far;
    this.tiles = m.tiles.map((t) => {
      const minX = m.x0 + t.tx * m.tile, minZ = m.z0 + t.tz * m.tile;
      return { minX, minZ, maxX: minX + m.tile, maxZ: minZ + m.tile, top: t.top, far: [-1, -1], chunk: -1, lod: -1, mesh: null, pending: false };
    });
    // dávky po dlaždicích (obě LOD dlaždice ve stejné dávce)
    const byTile: number[][] = this.tiles.map(() => []);
    const weight = this.tiles.map(() => 0);
    f.ranges.forEach((r, i) => { byTile[r.tile].push(i); weight[r.tile] += r.vn; if (r.lod === 2) this.stats.farTris += r.n / 3; });
    const groups = splitChunks(this.tiles.map((t, k) => ({ x: (t.minX + t.maxX) / 2, z: (t.minZ + t.maxZ) / 2, w: weight[k] })), RB_CHUNK_VERTS);
    groups.forEach((g, ci) => { for (const k of g) this.tiles[k].chunk = ci; });
    this.stats.buildings = m.buildings;
    this.stats.tiles = m.tiles.length;
    this.stats.ms = m.ms;
    this.stats.chunks = groups.length;
    if (!groups.length) { this.state = 'ready'; return; }
    this.build = { f, chunks: groups.map((g) => g.flatMap((k) => byTile[k])), ci: 0, ri: 0, cur: null, t0: performance.now(), frames: 0 };
  }

  /**
   * Jeden krok stavby dávek (volá update každý snímek): kopíruje geometrie do rozpracované dávky do RB_BUILD_MS;
   * hotovou dávku přidá do scény (nahraje se v render() tohoto snímku, instance jsou zatím skryté) a ve snímku
   * skončí (s rozpočtem nad RB_BUILD_MS, tedy při pomalých snímcích, pokračuje další dávkou). Po nahrání všech dávek přepne stav na 'ready' a update začne zviditelňovat dlaždice.
   */
  private pumpBuild(budgetMs = RB_BUILD_MS): void {
    const b = this.build!;
    b.frames++;
    if (b.ci >= b.chunks.length) {
      // vše nahrané: od teď culling celých dávek podle obálky a skrytí prázdných
      for (const bm of this.far) {
        bm.computeBoundingSphere();
        bm.frustumCulled = true;
        bm.visible = false;
      }
      this.farShown = this.far.map(() => 0);
      this.build = null;
      this.stats.buildMs = performance.now() - b.t0;
      this.stats.buildFrames = b.frames;
      this.state = 'ready';
      return;
    }
    const t0 = performance.now();
    const f = b.f;
    do {
      const ids = b.chunks[b.ci];
      if (!b.cur) {
        let nv = 0, ni = 0;
        for (const i of ids) { nv += f.ranges[i].vn; ni += f.ranges[i].n; }
        const bm = new THREE.BatchedMesh(ids.length, nv, ni, this.farMat);
        bm.name = `region-buildings:far${b.ci}`;
        bm.sortObjects = false;
        bm.frustumCulled = false; // do nahrání všech dávek: nahrát hned po přidání do scény
        bm.receiveShadow = false;
        bm.castShadow = false;
        b.cur = bm;
      }
      const bm = b.cur;
      const r = f.ranges[ids[b.ri]];
      const iid = bm.addInstance(bm.addGeometry(farGeometry(f, r)));
      bm.setVisibleAt(iid, false);
      const t = this.tiles[r.tile];
      t.far[r.lod - 1] = iid;
      if (++b.ri >= ids.length) {
        this.far.push(bm);
        // uvolní se, až ji karta opravdu dostane (onUpload); do té doby zůstává
        releaseAfterUpload(bm);
        this.group.add(bm);
        b.cur = null;
        b.ri = 0;
        b.ci++;
        // dávka na snímek (nahrání ~4 MB); s větším rozpočtem (pomalé snímky, workBudget.buildBudget) i další
        if (budgetMs <= RB_BUILD_MS || b.ci >= b.chunks.length) return;
      }
    } while (performance.now() - t0 < budgetMs);
  }

  private onTile(k: number, geo: RBGeo | null): void {
    this.inflight = Math.max(0, this.inflight - 1);
    const t = this.tiles[k];
    if (!t) return;
    t.pending = false;
    if (!geo || t.lod !== 0) return; // mezitím odletěl: zahodit
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(geo.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(geo.normal!, 3));
    g.setAttribute('color', new THREE.BufferAttribute(geo.color, 3, true));
    g.setAttribute('aFac', new THREE.BufferAttribute(geo.extra!, 3));
    g.setIndex(new THREE.BufferAttribute(geo.index, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(geo.sphere[0], geo.sphere[1], geo.sphere[2]), geo.sphere[3]);
    const mesh = new THREE.Mesh(g, this.lod0Material);
    mesh.name = `region-buildings:${k}`;
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    t.mesh = mesh;
    this.group.add(mesh);
    this.apply(t);
  }

  /** viditelnost úrovní dlaždice podle t.lod (LOD0 do načtení zastoupí LOD1) */
  private apply(t: Tile): void {
    const bm = this.far[t.chunk];
    const show0 = t.lod === 0 && !!t.mesh;
    if (t.mesh) t.mesh.visible = show0;
    if (!bm) return;
    if (t.far[0] >= 0) this.setFarVisible(t.chunk, t.far[0], t.lod === 1 || (t.lod === 0 && !show0));
    if (t.far[1] >= 0) this.setFarVisible(t.chunk, t.far[1], t.lod === 2);
  }

  private setFarVisible(chunk: number, iid: number, v: boolean): void {
    const bm = this.far[chunk];
    if (bm.getVisibleAt(iid) === v) return;
    bm.setVisibleAt(iid, v);
    bm.visible = (this.farShown[chunk] += v ? 1 : -1) > 0;
  }

  private dropMesh(t: Tile): void {
    if (!t.mesh) return;
    this.group.remove(t.mesh);
    t.mesh.geometry.dispose();
    t.mesh = null;
  }

  /** q = podíl dohledu podle kvality (viewFraction), zkracuje vzdálenosti LOD */
  update(camera: THREE.Camera, fogFar: number, q = 1, buildMs = RB_BUILD_MS): void {
    if (this.build) this.pumpBuild(buildMs);
    if (this.state !== 'ready') return;
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
    let lod0 = 0;
    for (let k = 0; k < this.tiles.length; k++) {
      const t = this.tiles[k];
      const dx = Math.max(t.minX - cx, 0, cx - t.maxX), dz = Math.max(t.minZ - cz, 0, cz - t.maxZ);
      const d = Math.hypot(dx, dz, Math.max(0, cy - t.top));
      const lod = pickLod(d, t.lod, fogFar, RB_LOD0 * q, RB_LOD1 * q);
      if (lod === 0 && !t.mesh && !t.pending && this.inflight < 2 && this.worker) {
        t.pending = true;
        this.inflight++;
        const req: RBWorkerReq = { t: 'tile', tile: k };
        this.worker.postMessage(req);
      }
      // LOD0 mesh drží v paměti s rezervou, dál ho uvolní
      if (t.mesh && d > RB_LOD0 * q * 1.8) this.dropMesh(t);
      if (lod !== t.lod) { t.lod = lod; this.apply(t); }
      if (t.mesh) lod0++;
    }
    this.stats.lod0Tiles = lod0;
  }

  dispose(): void {
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('online', this.onOnline);
    }
    this.clearLoadTimer();
    this.clearRetry();
    this.clearGeometry();
  }
}

/** geometrie jednoho rozsahu jako pohled do společných buferů workeru (bez kopie; BatchedMesh si ji zkopíruje) */
function farGeometry(f: RBFar, r: FarRange): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(f.position.subarray(r.v * 3, (r.v + r.vn) * 3), 3));
  g.setAttribute('color', new THREE.BufferAttribute(f.color.subarray(r.v * 3, (r.v + r.vn) * 3), 3, true));
  // indexy ve workeru jsou lokální pro geometrii dlaždice
  g.setIndex(new THREE.BufferAttribute(f.index.subarray(r.i, r.i + r.n), 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(r.sphere[0], r.sphere[1], r.sphere[2]), r.sphere[3]);
  // kvádr z koule: dávka musí znát oba obaly dřív, než se po nahrání uvolní vrcholy, a nikdo ho nezkouší přesněji
  g.boundingBox = g.boundingSphere.getBoundingBox(new THREE.Box3());
  return g;
}
