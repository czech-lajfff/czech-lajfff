import { Box3, Sphere, type BatchedMesh, type BufferAttribute, type BufferGeometry, type TypedArray } from 'three';

/** z pole zůstane jen typ: velikost indexu z něj při každém kreslení čte three.js i `core/batchCulling.ts` */
const KEPT = new Set<PropertyKey>(['BYTES_PER_ELEMENT', 'constructor', Symbol.toStringTag]);
const gone = new WeakSet<object>();

/** zástupce uvolněného pole: čtení, zápis i nové nahrání skončí chybou, ne prázdným modelem */
function placeholder(array: TypedArray, name: string): TypedArray {
  const fail = (): never => { throw new Error(`${name}: data už jsou jen na grafické kartě (render/releaseBatch.ts)`); };
  const proxy = new Proxy(new (array.constructor as new (n: number) => TypedArray)(0), {
    get: (t, key) => (KEPT.has(key) ? Reflect.get(t, key, t) : fail()),
    set: fail,
  });
  gone.add(proxy);
  return proxy;
}

type Uploaded = BufferAttribute & { isGLBufferAttribute?: boolean };

/** je pole atributu už jen na kartě? */
export const isReleased = (a: BufferAttribute): boolean => gone.has(a.array);

/**
 * Totéž pro jeden atribut, do kterého se už nezapisuje a který karta nejspíš už má: malý dílčí zápis donutí three.js
 * ohlásit nahrání (volá `onUpload` i po `updateBuffer`), potom se pole uvolní. Dosud nenahraný atribut se uvolní po
 * prvním nahrání celý.
 */
export function releaseUploadedAttribute(a: BufferAttribute, name: string): void {
  if (isReleased(a)) return;
  a.onUpload(() => { if (!isReleased(a)) a.array = placeholder(a.array as TypedArray, name); });
  a.addUpdateRange(0, a.itemSize);
  a.needsUpdate = true;
}

/** co už na kartu nahrálo `uploadParts`, uvolní hned; zbytek, až ho nahraje three.js při prvním kreslení */
function free(geometry: BufferGeometry, owner: string): void {
  const attributes = Object.entries(geometry.attributes) as [string, Uploaded][];
  if (geometry.index) attributes.push(['index', geometry.index]);
  for (const [name, a] of attributes) {
    if (isReleased(a)) continue;
    const drop = () => { if (!isReleased(a)) a.array = placeholder(a.array as TypedArray, `${owner}.${name}`); };
    if (a.isGLBufferAttribute) drop(); else a.onUpload(drop);
  }
}

/**
 * Totéž pro geometrii obyčejného předmětu scény, jehož vrcholy se po sestavení nečtou ani nepřepisují. Obalovou kouli musí
 * mít předem: výběr podle záběru by ji jinak počítal z vrcholů. Co se ještě nekreslilo, zůstává v paměti do prvního kreslení.
 */
export function releaseGeometryAfterUpload(geometry: BufferGeometry, owner: string): void {
  if (!geometry.boundingSphere) throw new Error(`${owner}: před uvolněním chybí obalová koule`);
  free(geometry, owner);
}

/** ověří, že dávka má známé obaly a nečte z ní náhrada multi_draw */
export function canReleaseAfterUpload(mesh: BatchedMesh): void {
  const infos = (mesh as unknown as { _geometryInfo: { boundingBox: Box3 | null; boundingSphere: Sphere | null }[] })._geometryInfo;
  if (infos.some((g) => !g.boundingBox || !g.boundingSphere)) throw new Error(`${mesh.name}: před uvolněním chybí obaly modelů`);
  if (mesh.userData.fallbackInstances || mesh.userData.fallbackCompact) throw new Error(`${mesh.name}: náhrada multi_draw čte indexy`);
}

/** uvolní jeden atribut dávky hned po nahrání na kartu (po předchozí kontrole `canReleaseAfterUpload`) */
export function releaseBatchAttribute(mesh: BatchedMesh, attribute: BufferAttribute, name: string): void {
  if (isReleased(attribute)) return;
  attribute.array = placeholder(attribute.array as TypedArray, `${mesh.name}.${name}`);
}

/**
 * Geometrii hotové dávky po nahrání na kartu uvolní z paměti. Jen pro dávky, do kterých se už nic nepřidá a jejichž
 * vrcholy nikdo nečte (paprsky, `fallbackInstances`, `fallbackCompact`). Po `dispose` se taková dávka znovu nenahraje,
 * musí se postavit nová. Obaly modelů musí být předem známé, výběr podle záběru by je jinak počítal z vrcholů.
 * Volat až po dokončení `uploadParts`. Po ztrátě kontextu se stránka načítá znovu (`Game.crash`), kopie dat tedy není potřeba.
 */
export function releaseAfterUpload(mesh: BatchedMesh): void {
  canReleaseAfterUpload(mesh);
  free(mesh.geometry, mesh.name);
}

/** spočítá obaly prvních `count` modelů dávky, dokud jsou jejich vrcholy v paměti (dávka si je pamatuje) */
export function computeBounds(mesh: BatchedMesh, count: number): void {
  const box = new Box3(), sphere = new Sphere();
  for (let id = 0; id < count; id++) { mesh.getBoundingBoxAt(id, box); mesh.getBoundingSphereAt(id, sphere); }
}
