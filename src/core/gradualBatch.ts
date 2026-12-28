// Velká dávka (BatchedMesh) bez zaseknutí: modely spojí do společných polí už worker, hlavní vlákno je jen převezme
// a po částech nahraje na grafickou kartu. Auta Ultra mají přes 150 MB dat, naráz by hra při prvním zapnutí stála.
import * as THREE from 'three';
import { uploadBudget } from './uploadBudget';

/** nejdelší souvislá práce v jednom snímku (ms); v dlouhých snímcích (`uploadBudget.slow`) jejich desetina, jako `StepRunner` trhu */
export const SLICE_MS = 4;
/** jeden kus dat pro grafickou kartu (bajty); kolik jich smí do snímku, řekne `uploadBudget.limit` */
const PART = 1 << 20;

/** rozsah a obal jednoho modelu ve společných polích */
export interface BatchPart { vertexStart: number; vertexCount: number; indexStart: number; indexCount: number; box: readonly number[]; sphere: readonly number[] }
type Batched = THREE.BatchedMesh & {
  _geometryInfo: object[]; _geometryCount: number; _geometryInitialized: boolean; _nextIndexStart: number; _nextVertexStart: number; _maxVertexCount: number; _maxIndexCount: number;
};

const nextFrame = () => new Promise<void>((done) => {
  // skrytá karta snímky nekreslí, příprava ale nesmí zůstat stát
  const timer = setTimeout(() => { uploadBudget.tick(performance.now()); done(); }, 250);
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame((at) => { uploadBudget.frame(at); clearTimeout(timer); setTimeout(done, 0); });
});

/**
 * Provede kroky tak, aby souvislá práce nepřesáhla `SLICE_MS`; krok s hodnotou `true` snímek ukončí vždy, krok se slibem po jeho splnění. Když `live`
 * po pauze vrátí false, práci opustí (generátor po sobě uklidí ve `finally`). Vlastní `pause` ve hře musí hlásit nový snímek
 * přes `uploadBudget.frame`, jinak se rozpočet nahrávání neobnoví.
 */
export async function inSlices(steps: Iterable<unknown>, pause: () => Promise<void> = nextFrame, now: () => number = () => performance.now(), live: () => boolean = () => true): Promise<void> {
  let from = now();
  for (const end of steps) {
    // slib (překlad shaderu, dokončení práce karty) se dočká a ukončí snímek, jako `StepRunner` trhu
    if (end instanceof Promise) await end.catch(() => {});
    else if (end !== true && now() - from < Math.max(SLICE_MS, Math.min(uploadBudget.slow, 1000) / 10)) continue;
    await pause();
    if (!live()) return;
    from = now();
  }
}

/** co po `uploadParts` zbývá uvolnit */
const uploads = new WeakMap<THREE.BufferGeometry, () => void>();

/**
 * Prázdná dávka převezme hotová společná pole (`geometry`) bez kopírování; stejný stav, jako by modely přidal
 * `addGeometry`. Indexy v poli už jsou posunuté o začátek vrcholů svého modelu. Model `parts[i]` dostane číslo `i`.
 */
export function adoptBatch(mesh: THREE.BatchedMesh, geometry: THREE.BufferGeometry, parts: readonly BatchPart[]): void {
  const m = mesh as Batched, last = parts[parts.length - 1], nv = last.vertexStart + last.vertexCount, ni = last.indexStart + last.indexCount;
  if (m._geometryCount || nv > m._maxVertexCount || ni > m._maxIndexCount) throw new Error('adoptBatch: dávka není prázdná nebo je malá');
  for (const name in geometry.attributes) m.geometry.setAttribute(name, geometry.attributes[name]);
  m.geometry.setIndex(geometry.index);
  m._geometryInitialized = true;
  for (const { vertexStart, vertexCount, indexStart, indexCount, box: b, sphere: s } of parts) m._geometryInfo.push({
    vertexStart, vertexCount, reservedVertexCount: vertexCount, indexStart, indexCount, reservedIndexCount: indexCount, start: indexStart, count: indexCount,
    boundingBox: new THREE.Box3(new THREE.Vector3(b[0], b[1], b[2]), new THREE.Vector3(b[3], b[4], b[5])), boundingSphere: new THREE.Sphere(new THREE.Vector3(s[0], s[1], s[2]), s[3]), active: true,
  });
  m._geometryCount = parts.length; m._nextVertexStart = nv; m._nextIndexStart = ni;
}

/**
 * Nahraje pole geometrie na grafickou kartu po kusech. three.js je jinak pošle celá v prvním snímku. Hotové buffery
 * převezme jako `GLBufferAttribute`; pole v paměti nechá, po dokončení je smí uvolnit `render/releaseBatch.ts`.
 * Geometrie se pak už nesmí měnit. Při ztrátě kontextu se atributy vrátí three.js, které po obnově nahraje, co je ještě v paměti.
 * Nedokončené nahrávání po sobě buffery smaže, hotové uvolní `releaseParts`.
 */
export function* uploadParts(gl: WebGL2RenderingContext, geometry: THREE.BufferGeometry): Generator<boolean> {
  const done: [THREE.BufferAttribute, object][] = [], buffers: WebGLBuffer[] = [];
  let lost = gl.isContextLost(), sent = 0;
  const onLost = () => {
    lost = true;
    for (const [attribute] of done) Object.assign(attribute, { isGLBufferAttribute: false });
    // buffery zanikly s kontextem
    buffers.length = 0;
  }, release = () => {
    gl.canvas.removeEventListener('webglcontextlost', onLost);
    for (const [attribute] of done) Object.assign(attribute, { isGLBufferAttribute: false });
    for (const buffer of buffers) gl.deleteBuffer(buffer);
    buffers.length = 0;
  };
  gl.canvas.addEventListener('webglcontextlost', onLost, { once: true });
  // Příkazy čekají ve frontě grafiky. Další kus se pošle, až zpracuje předchozí, jinak by na plnou frontu nebo na založení
  // velkého bufferu čekalo hlavní vlákno.
  function* settled(): Generator<boolean> {
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    try { do yield true; while (sync && !lost && gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED); }
    finally { if (sync) gl.deleteSync(sync); }
  }
  let whole = false;
  try {
    const all = Object.values(geometry.attributes) as THREE.BufferAttribute[];
    for (const attribute of [...all, geometry.index!]) {
      if (lost) return;
      const array = attribute.array, target = attribute === geometry.index ? gl.ELEMENT_ARRAY_BUFFER : gl.ARRAY_BUFFER, buffer = gl.createBuffer()!;
      buffers.push(buffer);
      const type = array instanceof Float32Array ? gl.FLOAT : array instanceof Int16Array ? gl.SHORT : array instanceof Uint8Array ? gl.UNSIGNED_BYTE
        : array instanceof Uint32Array ? gl.UNSIGNED_INT : array instanceof Uint16Array ? gl.UNSIGNED_SHORT : 0;
      if (!type) throw new Error('uploadParts: neznámý typ pole');
      // buffer indexů patří ke stavu VAO; cizí VAO se nesmí změnit
      const bound = (work: () => void) => {
        const vao = gl.getParameter(gl.VERTEX_ARRAY_BINDING) as WebGLVertexArrayObject | null;
        gl.bindVertexArray(null); gl.bindBuffer(target, buffer);
        work();
        gl.bindBuffer(target, null); gl.bindVertexArray(vao);
      };
      bound(() => gl.bufferData(target, array.byteLength, gl.STATIC_DRAW));
      yield* settled();
      if (lost) return;
      const step = PART / array.BYTES_PER_ELEMENT;
      for (let i = 0; i < array.length; i += step) {
        const count = Math.min(step, array.length - i);
        // v tomhle snímku už mohl nahrávat vánoční trh (render/uploadSteps.ts)
        while (!uploadBudget.take(count * array.BYTES_PER_ELEMENT)) { yield true; if (lost) return; }
        bound(() => gl.bufferSubData(target, i * array.BYTES_PER_ELEMENT, array, i, count));
        sent += PART;
        if (sent < uploadBudget.limit) yield false; else { yield* settled(); sent = 0; }
        if (lost) return;
      }
      done.push([attribute, { isGLBufferAttribute: true, buffer, type, elementSize: array.BYTES_PER_ELEMENT }]);
    }
    for (const [attribute, tag] of done) { attribute.clearUpdateRanges(); Object.assign(attribute, tag); }
    uploads.set(geometry, release);
    whole = true;
  } finally { if (!whole) release(); }
}

/**
 * Uvolní paměť grafické karty: buffery z `uploadParts` i ty, které po obnově kontextu založilo three.js, a s nimi VAO.
 * Pole v paměti zůstanou, geometrii jde znovu nahrát (pokud už je neuvolnil `releaseAfterUpload`).
 */
export function releaseParts(geometry: THREE.BufferGeometry): void {
  geometry.dispose();
  uploads.get(geometry)?.();
  uploads.delete(geometry);
}
