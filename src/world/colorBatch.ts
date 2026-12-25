import * as THREE from 'three';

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

  constructor(material: THREE.Material, opts: { name: string; instances?: number; vertices?: number; indices?: number; castShadow?: boolean; receiveShadow?: boolean }) {
    const inst = opts.instances ?? 64, vert = opts.vertices ?? 16384, idx = opts.indices ?? vert * 2;
    this.mesh = new THREE.BatchedMesh(inst, vert, idx, material);
    this.maxVertices = vert; this.maxIndices = idx;
    this.mesh.name = opts.name;
    this.mesh.castShadow = opts.castShadow ?? true;
    this.mesh.receiveShadow = opts.receiveShadow ?? true;
    this.mesh.sortObjects = false;
    // obalová koule celku se při přidávání instancí nepřepočítává; culling po instancích zůstává
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.customDepthMaterial = shadowDepth.batched;
  }

  /** připraví místo pro geometrii, která přijde za běhu: zvětšení dávky by ji nahrálo do karty celou znovu */
  reserve(vertices: number, indices: number): void {
    const v = this.vertices + vertices, i = this.indices + indices;
    if (v <= this.maxVertices && i <= this.maxIndices) return;
    this.maxVertices = Math.max(this.maxVertices, v); this.maxIndices = Math.max(this.maxIndices, i);
    this.mesh.setGeometrySize(this.maxVertices, this.maxIndices);
  }

  /** přidá geometrii (bez instance); vrací id geometrie */
  addGeometry(geo: THREE.BufferGeometry, color?: THREE.Color): number {
    const g = prepare(geo, color);
    const v = g.attributes.position.count, i = g.index!.count;
    const m = this.mesh;
    if (this.vertices + v > this.maxVertices || this.indices + i > this.maxIndices) {
      this.maxVertices = Math.max(this.maxVertices * 2, this.vertices + v);
      this.maxIndices = Math.max(this.maxIndices * 2, this.indices + i);
      m.setGeometrySize(this.maxVertices, this.maxIndices);
    }
    this.vertices += v; this.indices += i; this.geometries++;
    return m.addGeometry(g);
  }

  /** přidá instanci geometrie s maticí (svět, BatchedMesh sám je v počátku) */
  addInstance(geometryId: number, matrix?: THREE.Matrix4): number {
    const m = this.mesh;
    if (this.instances + 1 > m.maxInstanceCount) m.setInstanceCount(m.maxInstanceCount * 2);
    this.instances++;
    const id = m.addInstance(geometryId);
    if (matrix) m.setMatrixAt(id, matrix);
    return id;
  }

  /** uvolní instanci; její id může být znovu použito a nesmí zůstat v počtu obsazených */
  deleteInstance(id: number): void {
    this.mesh.deleteInstance(id);
    this.instances = Math.max(0, this.instances - 1);
  }

  /** geometrie + instance najednou */
  add(geo: THREE.BufferGeometry, matrix?: THREE.Matrix4, color?: THREE.Color): number {
    return this.addInstance(this.addGeometry(geo, color), matrix);
  }

  setMatrix(id: number, matrix: THREE.Matrix4): void { this.mesh.setMatrixAt(id, matrix); }
  setVisible(id: number, v: boolean): void { if (this.mesh.getVisibleAt(id) !== v) this.mesh.setVisibleAt(id, v); }
  setGeometry(id: number, geometryId: number): void { if (this.mesh.getGeometryIdAt(id) !== geometryId) this.mesh.setGeometryIdAt(id, geometryId); }
}

/** kopie geometrie jen s position/normal/color a indexem */
function prepare(geo: THREE.BufferGeometry, color?: THREE.Color): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  const n = geo.attributes.position.count;
  for (const attr of ['lodDoor', 'landmarkSurface', 'aFinish']) {
    if (geo.attributes[attr]) out.setAttribute(attr, geo.attributes[attr]);
  }
  out.setAttribute('position', geo.attributes.position);
  if (geo.attributes.normal) out.setAttribute('normal', geo.attributes.normal);
  else { out.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); out.computeVertexNormals(); }
  let col = geo.attributes.color as THREE.BufferAttribute | undefined;
  if (color || !col || col.itemSize !== 3 || col.normalized) {
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      if (color) { arr[i * 3] = color.r; arr[i * 3 + 1] = color.g; arr[i * 3 + 2] = color.b; } else if (col) { arr[i * 3] = col.getX(i); arr[i * 3 + 1] = col.getY(i); arr[i * 3 + 2] = col.getZ(i); } else arr.fill(1, i * 3, i * 3 + 3);
    }
    col = new THREE.BufferAttribute(arr, 3);
  }
  out.setAttribute('color', col);
  if (geo.index) out.setIndex(geo.index);
  else out.setIndex(Array.from({ length: n }, (_, i) => i));
  return out;
}
