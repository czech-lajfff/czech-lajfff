// Výběr viditelných instancí BatchedMesh bez volání metod a alokací na každou instanci.
//
// three.js v `_updateDrawParameters` pro každou instanci čte matici z textury do Matrix4, kopíruje obalovou kouli, násobí ji
// a zkouší ji proti šesti rovinám, v hlavním i v každém stínovém průchodu (přes 0,5 ms CPU na snímek). Tady je totéž
// počítání rozepsané nad poli. Výsledný seznam je stejný a ve stejném pořadí. Nepřímá textura se navíc nahraje jen
// tehdy, když se seznam proti minulému obsahu změnil. Řazené, drátové a XR dávky dál počítá three.js.
import * as THREE from 'three';

type Info = { start: number; count: number; boundingBox: THREE.Box3 | null; boundingSphere: THREE.Sphere | null };
type Batched = THREE.BatchedMesh & {
  _multiDrawStarts: Int32Array; _multiDrawCounts: Int32Array; _multiDrawCount: number; _mergedDrawCount: number;
  _multiDrawBytesPerElement: number; _visibilityChanged: boolean;
  _indirectTexture: THREE.DataTexture; _matricesTexture: THREE.DataTexture;
  _instanceInfo: { visible: boolean; active: boolean; geometryIndex: number }[];
  _geometryInfo: Info[];
  _updateDrawParameters: (camera: THREE.Camera, geometry: THREE.BufferGeometry, material: THREE.Material, format?: string, indirect?: THREE.DataTexture) => void;
};

const _matrix = new THREE.Matrix4(), _frustum = new THREE.Frustum(), _sphere = new THREE.Sphere();
/** nx, ny, nz, d šesti rovin záběru v souřadnicích dávky */
const P = new Float64Array(24);

/** obalový kvádr a koule geometrie stejně jako `getBoundingBoxAt` a `getBoundingSphereAt`, u velkých modelů řádově rychleji */
export function geometryBounds(position: ArrayLike<number>, index: ArrayLike<number> | null, start: number, count: number): { box: THREE.Box3; sphere: THREE.Sphere } {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = start, end = start + count; i < end; i++) {
    const v = (index ? index[i] : i) * 3, x = position[v], y = position[v + 1], z = position[v + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  const box = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)), sphere = new THREE.Sphere();
  box.getCenter(sphere.center);
  const { x: cx, y: cy, z: cz } = sphere.center;
  let r = 0;
  for (let i = start, end = start + count; i < end; i++) {
    const v = (index ? index[i] : i) * 3, x = position[v] - cx, y = position[v + 1] - cy, z = position[v + 2] - cz, d = x * x + y * y + z * z;
    if (d > r) r = d;
  }
  sphere.radius = Math.sqrt(r);
  return { box, sphere };
}

/** obálka geometrie dávky, spočítá se jednou; dávka stavěná po krocích si ji vyžádá předem */
export function sphereOf(batch: THREE.BatchedMesh, id: number): THREE.Sphere {
  const mesh = batch as unknown as Batched, { geometry } = batch;
  const info = mesh._geometryInfo[id];
  if (info.boundingSphere) return info.boundingSphere;
  const p = geometry.getAttribute('position') as THREE.BufferAttribute & { isInterleavedBufferAttribute?: boolean };
  if (!p.isInterleavedBufferAttribute && !p.normalized && p.itemSize === 3 && p.array instanceof Float32Array) {
    const b = geometryBounds(p.array, geometry.index?.array ?? null, info.start, info.count);
    // kvádr už mohla dávka znát z volání getBoundingBoxAt
    info.boundingBox ??= b.box;
    info.boundingSphere = b.sphere;
  } else mesh.getBoundingSphereAt(id, _sphere);
  return info.boundingSphere!;
}

/** nahradí výběr instancí pro všechny dávky; volat jednou před prvním vykreslením */
export function installBatchCulling(): void {
  const proto = THREE.BatchedMesh.prototype as unknown as Batched & { __fastCulling?: boolean };
  if (proto.__fastCulling) return;
  proto.__fastCulling = true;
  const original = proto._updateDrawParameters;
  proto._updateDrawParameters = function (this: Batched, camera, geometry, material, format = 'multiDraw', indirect = this._indirectTexture) {
    if (this.sortObjects || !this.perObjectFrustumCulled || format !== 'multiDraw' || (camera as THREE.ArrayCamera).isArrayCamera ||
      (material as THREE.MeshBasicMaterial).wireframe) {
      original.call(this, camera, geometry, material, format, indirect);
      return;
    }
    _frustum.setFromProjectionMatrix(_matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(this.matrixWorld),
      camera.coordinateSystem, camera.reversedDepth);
    for (let i = 0; i < 6; i++) { const q = _frustum.planes[i], o = i * 4; P[o] = q.normal.x; P[o + 1] = q.normal.y; P[o + 2] = q.normal.z; P[o + 3] = q.constant; }
    const index = geometry.index, bpe = index ? index.array.BYTES_PER_ELEMENT : 1;
    const instances = this._instanceInfo, geometries = this._geometryInfo, starts = this._multiDrawStarts, counts = this._multiDrawCounts;
    const ids = indirect.image.data as Uint32Array, m = this._matricesTexture.image.data as Float32Array;
    let n = 0, changed = false;
    outer: for (let i = 0, l = instances.length; i < l; i++) {
      const item = instances[i];
      if (!item.visible || !item.active) continue;
      const g = item.geometryIndex, info = geometries[g], s = info.boundingSphere ?? sphereOf(this, g), c = s.center, o = i * 16;
      const m0 = m[o], m1 = m[o + 1], m2 = m[o + 2], m4 = m[o + 4], m5 = m[o + 5], m6 = m[o + 6], m8 = m[o + 8], m9 = m[o + 9], m10 = m[o + 10];
      const x = m0 * c.x + m4 * c.y + m8 * c.z + m[o + 12], y = m1 * c.x + m5 * c.y + m9 * c.z + m[o + 13], z = m2 * c.x + m6 * c.y + m10 * c.z + m[o + 14];
      const sx = m0 * m0 + m1 * m1 + m2 * m2, sy = m4 * m4 + m5 * m5 + m6 * m6, sz = m8 * m8 + m9 * m9 + m10 * m10;
      const r = -s.radius * Math.sqrt(sx > sy ? (sx > sz ? sx : sz) : (sy > sz ? sy : sz));
      for (let k = 0; k < 24; k += 4) if (P[k] * x + P[k + 1] * y + P[k + 2] * z + P[k + 3] < r) continue outer;
      starts[n] = info.start * bpe;
      counts[n] = info.count;
      if (ids[n] !== i) { ids[n] = i; changed = true; }
      n++;
    }
    if (changed || indirect.version === 0) indirect.needsUpdate = true;
    this._multiDrawCount = n;
    this._mergedDrawCount = 0;
    this._multiDrawBytesPerElement = bpe;
    this._visibilityChanged = false;
  };
}
