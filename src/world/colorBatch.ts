import * as THREE from 'three';
import { isReleased } from '../render/releaseBatch';
import { halfAttribute } from './halfArray';

/**
 * Sdílené depth materiály stínového průchodu podle druhu objektu. Bez nich three.js kreslí všechny vrhače stínu
 * jedním depth materiálem a při každém střídání obyčejného meshe s BatchedMesh / InstancedMesh / SkinnedMesh
 * přepočítává parametry programu (getParameters, getProgramCacheKey: ~0,3–0,6 ms CPU na snímek). Totéž dělá střídání
 * dávek s barvami instancí a bez nich a postav s morfováním a bez něj, proto mají vlastní materiál.
 */
export const shadowDepth = {
  /** obyčejný mesh (sloučená geometrie) */
  mesh: new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }),
  batched: new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }),
  /** dávka s barvami instancí (setColorAt) */
  batchedColor: new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }),
  instanced: new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }),
  skinned: new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }),
  /** kostra s morfováním (`morphAttributes`) */
  skinnedMorph: new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }),
};

/**
 * Dávka geometrií s barvami vrcholů v jednom BatchedMesh: jeden draw call (WEBGL_multi_draw) pro libovolný počet
 * objektů se stejným materiálem, frustum culling po instancích (i ve stínovém průchodu). Kapacita roste sama.
 *
 * Geometrie musí mít `position` a `normal`; `color` se doplní z `color` argumentu (lineární barva materiálu),
 * chybějící index se vytvoří. Pro statické objekty (památky, mosty) i pohyblivé (vozy MHD, `setMatrix`).
 */
export class ColorBatch {
  readonly mesh: THREE.BatchedMesh;
  private vertices = 0;
  private indices = 0;
  private instances = 0;
  private geometries = 0;
  private maxVertices: number;
  private maxIndices: number;
  private readonly initial: readonly [vertices: number, indices: number];
  /** násobek kapacity při zaplnění; po `trim` menší, ať rezerva zase nenaroste na dvojnásobek */
  private growth = 2;
  /** místo smazaných geometrií, které uvolní až `trim` */
  private dead: [vertices: number, indices: number] = [0, 0];
  /** vyhrazené a ještě neobsazené vrcholy a indexy (`reserve`); `trim` je neodřízne */
  private pending = [0, 0];

  constructor(material: THREE.Material, opts: { name: string; instances?: number; vertices?: number; indices?: number; castShadow?: boolean; receiveShadow?: boolean }) {
    const inst = opts.instances ?? 64, vert = opts.vertices ?? 16384, idx = opts.indices ?? vert * 2;
    this.mesh = new THREE.BatchedMesh(inst, vert, idx, material);
    this.maxVertices = vert; this.maxIndices = idx;
    this.initial = [vert, idx];
    this.mesh.name = opts.name;
    this.mesh.castShadow = opts.castShadow ?? true;
    this.mesh.receiveShadow = opts.receiveShadow ?? true;
    this.mesh.sortObjects = false;
    // obalová koule celku se při přidávání instancí nepřepočítává; culling po instancích zůstává
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.customDepthMaterial = shadowDepth.batched;
    this.mesh.userData.packedColor = true;
  }

  /** připraví místo pro geometrii, která přijde za běhu: zvětšení dávky by ji nahrálo do karty celou znovu */
  reserve(vertices: number, indices: number): void {
    this.pending[0] += vertices; this.pending[1] += indices;
    const v = this.vertices + vertices, i = this.indices + indices;
    if (v <= this.maxVertices && i <= this.maxIndices) return;
    this.maxVertices = Math.max(this.maxVertices, v); this.maxIndices = Math.max(this.maxIndices, i);
    this.mesh.setGeometrySize(this.maxVertices, this.maxIndices);
  }

  /** přidá geometrii (bez instance); vrací id geometrie */
  addGeometry(geo: THREE.BufferGeometry, color?: THREE.Color): number {
    const g = packGeometry(geo, color);
    const v = g.attributes.position.count, i = g.index!.count;
    const m = this.mesh;
    if (this.vertices + v > this.maxVertices || this.indices + i > this.maxIndices) {
      this.maxVertices = Math.max(Math.ceil(this.maxVertices * this.growth), this.vertices + v);
      this.maxIndices = Math.max(Math.ceil(this.maxIndices * this.growth), this.indices + i);
      m.setGeometrySize(this.maxVertices, this.maxIndices);
    }
    // počty až po úspěchu: při výjimce by zůstaly bez geometrie, kterou lze smazat
    const id = m.addGeometry(g);
    this.vertices += v; this.indices += i; this.geometries++;
    this.pending[0] = Math.max(0, this.pending[0] - v); this.pending[1] = Math.max(0, this.pending[1] - i);
    return id;
  }

  /** přidá instanci geometrie s maticí (svět, BatchedMesh sám je v počátku) */
  addInstance(geometryId: number, matrix?: THREE.Matrix4): number {
    const m = this.mesh;
    if (this.instances + 1 > m.maxInstanceCount) m.setInstanceCount(m.maxInstanceCount * 2);
    const id = m.addInstance(geometryId);
    this.instances++;
    if (matrix) m.setMatrixAt(id, matrix);
    return id;
  }

  /** uvolní instanci; její id může být znovu použito a nesmí zůstat v počtu obsazených */
  deleteInstance(id: number): void {
    this.mesh.deleteInstance(id);
    this.instances = Math.max(0, this.instances - 1);
  }

  /** smaže geometrii i s jejími instancemi (`instances` = kolik jich má); místo uvolní až `trim` */
  deleteGeometry(geometryId: number, instances = 1): void {
    const range = this.mesh.getGeometryRangeAt(geometryId)!;
    this.dead[0] += range.reservedVertexCount; this.dead[1] += range.reservedIndexCount;
    this.mesh.deleteGeometry(geometryId);
    this.instances = Math.max(0, this.instances - instances);
    this.geometries--;
  }

  /**
   * Zmenší buffery na obsazené místo s rezervou `slack`, nejméně na počáteční velikost: po zdvojnásobování zůstává až
   * polovina prázdná, v paměti procesoru i karty. Kopíruje celou dávku, volá se za načítací obrazovkou.
   */
  trim(slack = 1 / 16): void {
    // dávka s uvolněnými indexy (Bridges.dropCopies) už se nepřestavuje
    if (this.mesh.geometry.index && isReleased(this.mesh.geometry.index)) return;
    if (this.dead[0] || this.dead[1]) {
      this.mesh.optimize();
      this.vertices -= this.dead[0]; this.indices -= this.dead[1];
      this.dead = [0, 0];
    }
    this.growth = 1.25;
    const fit = (used: number, floor: number, now: number) => Math.min(now, Math.max(floor, Math.ceil(used * (1 + slack))));
    const v = fit(this.vertices + this.pending[0], this.initial[0], this.maxVertices), i = fit(this.indices + this.pending[1], this.initial[1], this.maxIndices);
    if (v === this.maxVertices && i === this.maxIndices) return;
    this.maxVertices = v; this.maxIndices = i;
    this.mesh.setGeometrySize(v, i);
  }

  /** geometrie + instance najednou */
  add(geo: THREE.BufferGeometry, matrix?: THREE.Matrix4, color?: THREE.Color): number {
    return this.addInstance(this.addGeometry(geo, color), matrix);
  }

  setMatrix(id: number, matrix: THREE.Matrix4): void { this.mesh.setMatrixAt(id, matrix); }
  setVisible(id: number, v: boolean): void { if (this.mesh.getVisibleAt(id) !== v) this.mesh.setVisibleAt(id, v); }
  setGeometry(id: number, geometryId: number): void { if (this.mesh.getGeometryIdAt(id) !== geometryId) this.mesh.setGeometryIdAt(id, geometryId); }
}

/**
 * three.js překládá jiný program pro barvu se čtyřmi složkami (USE_COLOR_ALPHA). Prázdná dávka barvu ještě nemá,
 * přeložila by se bez alfy a s první geometrií znovu za běhu. Po dobu `compile` proto dostane zástupný atribut.
 */
export function withBatchColors<T>(scene: THREE.Object3D, compile: () => T): T {
  const color = new THREE.BufferAttribute(new Float32Array(12), 4), set: THREE.BufferGeometry[] = [];
  scene.traverse((o) => {
    const g = (o as THREE.Mesh).geometry;
    if (!o.userData.packedColor || g.attributes.color) return;
    g.setAttribute('color', color); set.push(g);
  });
  try { return compile(); } finally { for (const g of set) g.deleteAttribute('color'); }
}

/**
 * Kopie geometrie ve formátu dávky (position/normal/color, pomocné atributy a index). Vrchol má místo 36 B jen 24 B:
 * normála jsou čtyři normalizované bajty a barva čtyři half floaty (záporné hodnoty a hodnoty nad 1 nesou značky
 * pro shadery, proto ne celá čísla). Oba atributy mají šířku po čtyřech bajtech, jinak si je ovladač překopíruje.
 */
export function packGeometry(geo: THREE.BufferGeometry, color?: THREE.Color): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  const n = geo.attributes.position.count;
  for (const attr of ['lodDoor', 'landmarkSurface', 'aFinish']) {
    if (geo.attributes[attr]) out.setAttribute(attr, geo.attributes[attr]);
  }
  out.setAttribute('position', geo.attributes.position);
  let source = geo.attributes.normal;
  if (!source) {
    const t = new THREE.BufferGeometry().setAttribute('position', geo.attributes.position);
    t.setIndex(geo.index); t.computeVertexNormals(); source = t.attributes.normal;
  }
  const normal = new THREE.BufferAttribute(new Int8Array(n * 4), 4, true);
  const src = plain(source);
  if (src) for (let i = 0; i < n; i++) setNormal(normal, i, src[3 * i], src[3 * i + 1], src[3 * i + 2]);
  else for (let i = 0; i < n; i++) setNormal(normal, i, source.getX(i), source.getY(i), source.getZ(i));
  out.setAttribute('normal', normal);
  const values = new Float32Array(n * 4), col = geo.attributes.color;
  const rgb = !color && col ? plain(col) : null;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    if (rgb) { values[o] = rgb[3 * i]; values[o + 1] = rgb[3 * i + 1]; values[o + 2] = rgb[3 * i + 2]; values[o + 3] = 1; continue; }
    values[o] = color ? color.r : col ? col.getX(i) : 1;
    values[o + 1] = color ? color.g : col ? col.getY(i) : 1;
    values[o + 2] = color ? color.b : col ? col.getZ(i) : 1;
    values[o + 3] = 1;
  }
  out.setAttribute('color', halfAttribute(values, 4));
  if (geo.index) out.setIndex(geo.index);
  else out.setIndex(Array.from({ length: n }, (_, i) => i));
  return out;
}

/** pole atributu, když se dá číst přímo po trojicích (bez prokládání a normalizace), jinak null */
function plain(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): Float32Array | null {
  return a.array instanceof Float32Array && a.itemSize === 3 && !a.normalized && !(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? a.array : null;
}

/** jednotková normála do bajtového atributu (delší by se ořízla a změnila směr) */
export function setNormal(a: THREE.BufferAttribute, i: number, x: number, y: number, z: number): void {
  const l = Math.hypot(x, y, z) || 1;
  a.setXYZ(i, x / l, y / l, z / l);
}
