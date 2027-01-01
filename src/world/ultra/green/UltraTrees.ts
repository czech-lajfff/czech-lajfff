// Podrobné stromy Ultra kolem kamery: převezmou stromy z prstenců (`TreeRings.detail`) na stejných místech, stejně
// vysoké a stejně natočené. Dvě dávky (dřevo a větvičky s listím) = dva draw cally na průchod; druhy se staví ve workeru,
// až když jsou poprvé v dosahu, do té doby je kreslí prstence.
import * as THREE from 'three';
import { reportWorkerAssetFailure } from '../../../core/workerAssetFailure';
import { TREE_KINDS, type TreeKind } from '../../treeKinds';
import { retryDelay } from '../../tileRetry';
import { treeSeasonTexture, type TreeDetail, type TreeRef, type TreeRings } from '../../trees';
import { LEVELS, VARIANTS, type KindMeshes, type TreeMeshData } from './treeMesh';
import { FlowerBeds, type BedSource } from './flowerBeds';
import { HEDGE_KINDS, hedgeParts } from './hedge';
import { coarseShadows } from './coarseShadows';
import { BAND, kindIndex, treeUniforms, twigMaterial, woodMaterial } from './treeShaders';
import type { TreeJob, TreeResult } from './treeWorker';
import type { TwigAtlas } from './twigAtlas';
import { queueArrayUpload } from '../../../render/arrayUpload';
import { uploadOnce } from '../../../render/uploadOnce';
import { fetchIdleBytes } from '../../../data/idleFetch';

const ULTRA_IDLE_MS = 15_000;

const ROOT = `${import.meta.env.BASE_URL}textures/ultra/`;
const CELL = 512, LAYERS = 8;
/** nejvíc stromů v podrobném modelu, zbytek nechá prstencům */
const CAP = 2600;
/** nejvíc dvoumetrových dílů živých plotů (hedge.ts) */
const HEDGE_CAP = 1600;
/** přesah úseku plotu na každém konci (m) */
const HEDGE_JOIN = 0.16;
const ROOM = (CAP + HEDGE_CAP) * 2;
/** krok, po kterém se seznam přepočítá (TreeRings.STEP), rezerva pro prolnutí */
const SLACK = 7;

export interface UltraTreesContext {
  rings: TreeRings;
  camera: THREE.Camera;
  /** teplota (°C) a mlha 0–1: jinovatka */
  air: () => { temp: number; fog: number };
  beds: BedSource;
}

/** jinovatka: mráz a vlhký vzduch, v mlze nejsilnější */
export const frostAt = (temp: number, fog: number): number => Math.min(1, Math.max(0, -temp / 4)) * Math.min(1, Math.max(0, fog - 0.1) * 1.6);

async function layers(name: string, color: boolean): Promise<THREE.DataArrayTexture> {
  const r = await fetchIdleBytes(`${ROOT}${name}.webp`, { idleMs: ULTRA_IDLE_MS, label: `${name}.webp` });
  if (!r.ok || !r.bytes) throw new Error(`${name}.webp: ${r.status}`);
  const bmp = await createImageBitmap(new Blob([r.bytes], { type: 'image/webp' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), cv = document.createElement('canvas');
  cv.width = CELL * 4; cv.height = CELL * 2;
  const g = cv.getContext('2d', { willReadFrequently: true })!, data = new Uint8Array(CELL * CELL * 4 * LAYERS);
  g.drawImage(bmp, 0, 0);
  bmp.close();
  // řádek 0 textury je dole
  for (let l = 0; l < LAYERS; l++) {
    const px = new Uint32Array(g.getImageData((l % 4) * CELL, Math.floor(l / 4) * CELL, CELL, CELL).data.buffer), to = new Uint32Array(data.buffer, l * CELL * CELL * 4, CELL * CELL);
    for (let y = 0; y < CELL; y++) to.set(px.subarray((CELL - 1 - y) * CELL, (CELL - y) * CELL), y * CELL);
  }
  const t = new THREE.DataArrayTexture(data, CELL, CELL, LAYERS);
  t.name = `ultra:${name}`;
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return uploadOnce(t);
}

function twigTexture(name: string, a: TwigAtlas, data: Uint8Array[]): THREE.DataTexture {
  const t = new THREE.DataTexture(data[0], a.width, a.height);
  t.name = `ultra:${name}`;
  t.mipmaps = data.map((d, i) => ({ data: d, width: a.width >> i, height: a.height >> i })) as unknown as THREE.DataTexture['mipmaps'];
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return uploadOnce(t);
}

/** vrcholy v kompaktních typech: 32 B místo 48 B */
function geometry(m: TreeMeshData): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), n = new Int8Array(m.position.length / 3 * 4);
  for (let i = 0; i < m.normal.length / 3; i++) for (let c = 0; c < 3; c++) n[i * 4 + c] = Math.round(Math.max(-1, Math.min(1, m.normal[i * 3 + c])) * 127);
  g.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(n, 4, true));
  g.setAttribute('aUv', new THREE.BufferAttribute(m.uv, 2));
  g.setAttribute('aTree', new THREE.BufferAttribute(m.tree, 4));
  g.setIndex(new THREE.BufferAttribute(m.index, 1));
  return g;
}

/** dávka s pevnou zásobou instancí; geometrie přibývají, jak druhy dojíždějí */
class Batch {
  readonly mesh: THREE.BatchedMesh;
  private ids: number[] = [];
  private shown = 0;
  private vertices = 0;
  private indices = 0;
  private room: [number, number];
  /** dvojice podrobná a hrubší geometrie pro stíny */
  private readonly coarse: number[] = [];
  private readonly distant: number[] = [];

  constructor(name: string, m: { mat: THREE.Material; depth: THREE.Material }, cap: number) {
    this.room = [120_000, 240_000];
    this.mesh = new THREE.BatchedMesh(cap, ...this.room, m.mat);
    this.mesh.name = name;
    this.mesh.customDepthMaterial = m.depth;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.sortObjects = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 0.5;
    this.mesh.visible = false;
    coarseShadows(this.mesh, this.coarse, this.distant);
  }
  /** úrovně jednoho stromu od nejpodrobnější */
  addLevels(levels: TreeMeshData[]): number[] {
    const ids = levels.map((l) => this.add(l));
    this.coarse.push(ids[0], ids[1]);
    this.distant.push(ids[0], ids[2], ids[1], ids[2]);
    return ids;
  }
  private add(d: TreeMeshData): number {
    const v = d.position.length / 3, i = d.index.length, [rv, ri] = this.room;
    if (this.vertices + v > rv || this.indices + i > ri) {
      this.room = [Math.max(this.vertices + v, Math.ceil(rv * 1.6)), Math.max(this.indices + i, Math.ceil(ri * 1.6))];
      this.mesh.setGeometrySize(...this.room);
    }
    this.vertices += v; this.indices += i;
    const g = geometry(d), id = this.mesh.addGeometry(g);
    g.dispose();
    return id;
  }
  set(k: number, geometry: number, matrix: THREE.Matrix4, info: THREE.Vector4): void {
    const m = this.mesh;
    if (k === this.ids.length) this.ids.push(m.addInstance(geometry));
    const id = this.ids[k];
    m.setGeometryIdAt(id, geometry);
    m.setMatrixAt(id, matrix);
    m.setColorAt(id, info as unknown as THREE.Color);
    if (k >= this.shown) m.setVisibleAt(id, true);
  }
  end(n: number): void {
    for (let k = n; k < this.shown; k++) this.mesh.setVisibleAt(this.ids[k], false);
    this.shown = n;
    this.mesh.visible = n > 0;
  }
}

export class UltraTrees implements TreeDetail {
  readonly group = new THREE.Group();
  private wood = new Batch('ultra:dřevo stromů', woodMaterial(), ROOM);
  private twigs = new Batch('ultra:větvičky a listy', twigMaterial(), ROOM);
  private bare = new Batch('ultra:holé větvičky', twigMaterial(true), ROOM);
  /** druh → geometrie podle varianty a úrovně; větvičky se do dávky přidají, až když je v ní druh poprvé potřeba */
  private kinds = new Map<number, { wood: number[][]; twig: TreeMeshData[][] | null; leafy: number[][] | null; bare: number[][] | null }>();
  private wanted = new Set<TreeKind>();
  private readonly beds: FlowerBeds;
  private worker: Worker | null = null;
  private fails = 0;
  private retry = 0;
  private on = false;
  private matrix = new THREE.Matrix4();
  private part = new THREE.Matrix4();
  private info = new THREE.Vector4();
  private eye = new THREE.Vector3();
  private frostTime = -1;
  /** stromů v jednotlivých úrovních (ladění a testy) */
  readonly stats = [0, 0, 0];

  constructor(private ctx: UltraTreesContext) {
    this.group.name = 'ultra-trees';
    this.bare.mesh.castShadow = this.bare.mesh.receiveShadow = true;
    this.beds = new FlowerBeds(ctx.beds);
    this.group.add(this.wood.mesh, this.twigs.mesh, this.bare.mesh, this.beds.group);
    treeUniforms.uSeason.value = treeSeasonTexture;
    treeUniforms.uRing.value = ctx.rings.reach;
    this.wood.mesh.onBeforeRender = ((prev) => function (this: THREE.BatchedMesh, ...a: Parameters<THREE.BatchedMesh['onBeforeRender']>) { eye(); prev.apply(this, a); })(this.wood.mesh.onBeforeRender);
    const eye = () => { treeUniforms.uEye.value.setFromMatrixPosition(this.ctx.camera.matrixWorld); this.frost(); };
  }

  /** kůra ze souborů a atlas větviček z workeru */
  async load(): Promise<this> {
    try { return await this.prepare(); }
    catch (error) {
      // Neúspěšnou instanci ultraMode nepřevezme, takže by její worker přežil i další pokus.
      this.dispose();
      throw error;
    }
  }

  private async prepare(): Promise<this> {
    const [bark, barkN, atlas, first] = await Promise.all([layers('kura', true), layers('kura-n', false), this.ask({ t: 'atlas' }), this.ask({ t: 'kind', kind: 'lipa' })]);
    if (atlas.t !== 'atlas' || first.t !== 'kind') throw new Error('odpověď workeru');
    await queueArrayUpload(bark, barkN);
    treeUniforms.uBark.value = bark; treeUniforms.uBarkN.value = barkN;
    treeUniforms.uTwigWood.value = twigTexture('větvičky', atlas.atlas, atlas.atlas.wood); treeUniforms.uTwigLeaf.value = twigTexture('listy', atlas.atlas, atlas.atlas.leaf);
    // prázdnou dávku nejde předem přeložit
    this.receive(first.meshes);
    const model = this.kinds.get(TREE_KINDS.indexOf('lipa'))!;
    this.twig(model, false); this.twig(model, true);
    for (const b of [this.wood, this.twigs, this.bare]) { b.set(0, 0, this.matrix, this.info); b.end(0); }
    return this;
  }

  private ask(job: TreeJob): Promise<TreeResult> {
    const w = this.start();
    return new Promise((ok, fail) => {
      const cleanup = () => {
        w.removeEventListener('message', got);
        w.removeEventListener('error', failed);
      };
      const failed = (e: ErrorEvent) => {
        cleanup();
        fail(new Error(e.message));
      };
      const got = (e: MessageEvent<TreeResult>) => {
        if (e.data.t !== job.t) return;
        cleanup();
        ok(e.data);
      };
      w.addEventListener('error', failed);
      w.addEventListener('message', got);
      w.postMessage(job);
    });
  }

  private start(): Worker {
    if (this.worker) return this.worker;
    const w = this.worker = new Worker(new URL('./treeWorker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<TreeResult>) => { if (e.data.t === 'kind') { this.fails = 0; this.receive(e.data.meshes); } };
    w.onerror = (e) => {
      reportWorkerAssetFailure('ultra-trees');
      // druhy, které nedorazily, zatím kreslí prstence; další pokus s prodlevou
      e.preventDefault();
      w.terminate();
      this.worker = null;
      this.wanted.clear();
      this.retry = performance.now() + retryDelay(++this.fails);
    };
    return w;
  }

  private receive(m: KindMeshes): void {
    if (this.kinds.has(TREE_KINDS.indexOf(m.kind))) return;
    this.kinds.set(TREE_KINDS.indexOf(m.kind), { wood: m.wood.map((v) => this.wood.addLevels(v)), twig: m.twig, leafy: null, bare: null });
    this.wanted.delete(m.kind);
    if (this.on) this.ctx.rings.refresh();
  }

  private twig(model: { twig: TreeMeshData[][] | null; leafy: number[][] | null; bare: number[][] | null }, bare: boolean): number[][] {
    const key = bare ? 'bare' : 'leafy';
    if (model[key]) return model[key];
    const batch = bare ? this.bare : this.twigs;
    const ids = model[key] = model.twig!.map((v) => batch.addLevels(v));
    if (model.leafy && model.bare) model.twig = null;
    return ids;
  }

  /** bez listů i květů (řádky: seasons.ts, seasonTable) */
  private leafless(kind: number, v: number): boolean {
    const { data, width } = treeSeasonTexture.image as { data: Float32Array; width: number }, row = Math.floor(v * 8) * 2;
    return data[(row * width + kind) * 4 + 3] < 0.01 && data[((row + 1) * width + kind) * 4 + 3] < 0.01;
  }

  private request(kind: TreeKind): void {
    if (this.wanted.has(kind) && this.worker) return;
    if (performance.now() < this.retry) return;
    this.wanted.add(kind);
    this.start().postMessage({ t: 'kind', kind } satisfies TreeJob);
  }

  install(): void { this.on = true; this.ctx.rings.group.add(this.group); this.ctx.rings.detail = this; this.ctx.rings.refresh(); }
  uninstall(): void {
    this.on = false;
    this.group.removeFromParent();
    if (this.ctx.rings.detail === this) this.ctx.rings.detail = null;
    this.ctx.rings.refresh();
  }

  /** po delším vypnutí Ultra: textury i dávky pryč z karty, další zapnutí je složí znovu */
  dispose(): void {
    this.uninstall();
    this.worker?.terminate(); this.worker = null;
    for (const b of [this.wood, this.twigs, this.bare]) {
      b.mesh.dispose();
      (b.mesh.material as THREE.Material).dispose();
      b.mesh.customDepthMaterial?.dispose();
    }
    for (const key of ['uBark', 'uBarkN', 'uTwigWood', 'uTwigLeaf'] as const) {
      treeUniforms[key].value?.dispose();
      treeUniforms[key].value = null;
    }
  }

  /** stromy od nejbližšího; vrací ty, které zůstanou prstencům (co se nevejde, druhy na cestě) */
  take(found: TreeRef[]): TreeRef[] {
    const rest: TreeRef[] = [], { matrix, info, part } = this;
    let k = 0, trees = 0, parts = 0, leafy = 0, bare = 0;
    const cam = this.ctx.camera.getWorldPosition(this.eye);
    this.beds.update(cam);
    this.stats.fill(0);
    for (const f of found) {
      const src = f.m.instanceColor!.array as Float32Array, kind = Math.round(src[f.i * 3]), index = kindIndex(kind);
      const model = index < 0 ? undefined : this.kinds.get(kind);
      const hedge = HEDGE_KINDS.includes(TREE_KINDS[kind] as TreeKind);
      if (!model || (hedge ? parts >= HEDGE_CAP : trees >= CAP)) { if (index >= 0 && !model) this.request(TREE_KINDS[kind] as TreeKind); rest.push(f); continue; }
      const v = src[f.i * 3 + 1], seed = (v * 57) % 1, shape = Math.floor(seed * 997) % VARIANTS;
      const empty = this.leafless(kind, v), twig = this.twig(model, empty)[shape];
      f.m.getMatrixAt(f.i, matrix);
      const e = matrix.elements, half = Math.hypot(e[0], e[1], e[2]), n = hedge ? hedgeParts(half) : 1;
      // konce úseků přesahují o kus šířky, aby se zahnutý plot v ohybech nerozevřel
      const join = 1 + HEDGE_JOIN / Math.max(half, HEDGE_JOIN);
      if (hedge) parts += n; else trees++;
      const { x: d0, y: d1 } = hedge ? treeUniforms.uLodHedge.value : treeUniforms.uLod.value;
      for (let p = 0; p < n; p++) {
        let d = Math.sqrt(f.d2), at = matrix;
        if (hedge) {
          // díly těsně za sebou; vzdálenost má každý svou, dlouhý úsek jinak přepne úroveň najednou
          const q = part.copy(matrix).elements, s = ((2 * p + 1) / n - 1) * join;
          for (let c = 0; c < 3; c++) { q[c] = (e[c] / n) * join; q[12 + c] = e[12 + c] + e[c] * s; }
          d = Math.hypot(q[12] - cam.x, q[13] - cam.y, q[14] - cam.z);
          at = part;
        }
        for (let l = 0; l < LEVELS; l++) {
          const from = l === 0 ? 0 : (l === 1 ? d0 : d1) - BAND - SLACK, to = l === 0 ? d0 + SLACK : l === 1 ? d1 + SLACK : Infinity;
          if (d < from || d > to) continue;
          info.set(index, v, l, (seed + p * 0.618) % 1);
          this.wood.set(k, model.wood[shape][l], at, info);
          if (empty) this.bare.set(bare++, twig[l], at, info); else this.twigs.set(leafy++, twig[l], at, info);
          this.stats[l]++;
          k++;
        }
      }
    }
    this.wood.end(k);
    this.twigs.end(leafy);
    this.bare.end(bare);
    return rest;
  }

  /** jinovatka naroste a zmizí během pár minut, při prvním snímku hned */
  private frost(): void {
    const now = performance.now() / 1000, { temp, fog } = this.ctx.air(), want = frostAt(temp, fog), u = treeUniforms.uFrost;
    u.value = this.frostTime < 0 ? want : u.value + (want - u.value) * Math.min(1, (now - this.frostTime) / 40);
    this.frostTime = now;
  }
}
