// Nahrání velkých geometrií a textur na grafickou kartu po krocích, dřív než je první snímek potřebuje. three.js je jinak
// nahraje všechny naráz ve snímku, kdy se předmět poprvé ukáže.
import * as THREE from 'three';
import { inSlices } from '../core/gradualBatch';
import { uploadBudget } from '../core/uploadBudget';
import { isReleased } from './releaseBatch';

/** nejvýš tolik bajtů bufferu v jednom kroku */
const CHUNK = 512 * 1024;

/** splní se, až karta dokončí dosud zadanou práci; hlavní vlákno přitom nečeká */
function gpuDone(gl: WebGL2RenderingContext): Promise<void> {
  return new Promise((done) => {
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) { done(); return; }
    gl.flush();
    const check = () => { if (gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.UNSIGNALED) { setTimeout(check, 4); return; } gl.deleteSync(sync); done(); };
    setTimeout(check, 4);
  });
}

/** počká na snímek, do kterého se vejde `bytes`; slib ukončí práci v tomto snímku (StepRunner v city/ultra/ultraMarket.ts) */
function* room(bytes: number): Generator<Promise<unknown>, void> { while (!uploadBudget.take(bytes)) yield Promise.resolve(); }

const probeMaterials = new WeakMap<THREE.WebGLRenderer, { shown: THREE.MeshBasicMaterial; hidden: THREE.MeshBasicMaterial }>();

/**
 * Materiály pomocného předmětu žijí s vykreslovačem: zrušený materiál by three.js připravil o program a každé další
 * nahrávání by ho za jízdy překládalo znovu. Jsou dva, aby si souběžná nahrávání nepřepínala `visible` na jednom.
 */
function materialsFor(renderer: THREE.WebGLRenderer) {
  let materials = probeMaterials.get(renderer);
  if (materials) return materials;
  const make = (visible: boolean) => new THREE.MeshBasicMaterial({ colorWrite: false, depthTest: false, depthWrite: false, visible });
  const made = materials = { shown: make(true), hidden: make(false) };
  probeMaterials.set(renderer, made);
  const dispose = renderer.dispose;
  renderer.dispose = () => {
    made.shown.dispose(); made.hidden.dispose();
    probeMaterials.delete(renderer);
    renderer.dispose = dispose;
    dispose.call(renderer);
  };
  return made;
}

/**
 * Krok = díl atributu nebo indexu, nebo celá textura. three.js si buffery pamatuje podle atributu, proto je nahraje i pomocný předmět,
 * ke kterému je atribut na chvíli připojený; skutečný předmět je pak už jen použije. Nic se nekreslí.
 */
export function* uploadSteps(renderer: THREE.WebGLRenderer, geometries: readonly THREE.BufferGeometry[], textures: readonly THREE.Texture[] = [], wholeAttributes = false): Generator<Promise<unknown> | void, void> {
  const target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }), scene = new THREE.Scene(), camera = new THREE.Camera();
  const probe = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)), { shown, hidden } = materialsFor(renderer);
  // index se nahraje až při volání kreslení, to má proto nulovou délku
  probe.setDrawRange(0, 0);
  const mesh = new THREE.Mesh(probe, shown);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const inTarget = <T>(run: () => T): T => {
    const before = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
    renderer.setRenderTarget(target);
    try { return run(); } finally { renderer.setRenderTarget(before, face, mip); }
  };
  const gl = renderer.getContext() as WebGL2RenderingContext, draw = () => inTarget(() => renderer.render(scene, camera));
  // po `uploadBudget.limit` bajtech se počká, až je karta zpracuje; s plnou frontou příkazů by další nahrání zastavilo hlavní vlákno
  let sent = 0;
  /** nahraje připojený atribut: malý najednou, velký nejdřív jen založí a pak doplní po dílech */
  const upload = function* (a: THREE.BufferAttribute): Generator<Promise<unknown> | void, void> {
    // atribut sdílený s předchozí geometrií už na kartě je a pole nemá
    if (isReleased(a)) return;
    const { array } = a;
    const drawTrack = (empty: boolean): boolean => {
      let created = false;
      const own = Object.getOwnPropertyDescriptor(gl, 'bufferData'), bufferData = gl.bufferData;
      // buffer té velikosti bez dat; obsah doplní částečné nahrání (updateRanges), které three.js umí samo
      gl.bufferData = ((to: number, data: unknown, ...rest: unknown[]) => {
        if (data === array) created = true;
        return Reflect.apply(bufferData, gl, [to, empty && data === array ? array.byteLength : data, ...rest]);
      }) as typeof gl.bufferData;
      try { draw(); } finally { if (own) Object.defineProperty(gl, 'bufferData', own); else delete (gl as Partial<WebGLRenderingContext>).bufferData; }
      return created;
    };
    // Při čekání na terén je čas jen na několik snímků. Celý atribut lze kdykoliv
    // opustit bez neúplného bufferu a opakovaného nahrávání při prvním kreslení.
    if (wholeAttributes) {
      // createBuffer po založení nemaže staré rozsahy (např. z BatchedMesh.addGeometry): při příští malé změně by se poslaly znovu
      if (drawTrack(false)) a.clearUpdateRanges();
      yield;
      return;
    }
    if (sent >= uploadBudget.limit) { yield gpuDone(gl); sent = 0; }
    if (array.byteLength <= CHUNK) {
      yield* room(array.byteLength); sent += array.byteLength;
      if (drawTrack(false)) a.clearUpdateRanges();
      yield;
      return;
    }
    // three.js hlásí `onUpload` po založení bufferu i po každém dílu; kdo v něm pole uvolňuje, vzal by ho dřív, než se nahraje celé
    const uploaded = a.onUploadCallback;
    a.onUploadCallback = () => {};
    let complete = false;
    try {
      // createBuffer po založení nemaže staré rozsahy (např. z BatchedMesh.addGeometry): celý obsah stejně pošlou díly
      if (drawTrack(true)) a.clearUpdateRanges();
      // podle verze se pozná, že mezi díly do pole zapsal někdo jiný
      let version = a.version;
      yield;
      const count = Math.floor(CHUNK / array.BYTES_PER_ELEMENT);
      for (let start = 0; start < array.length; start += count) {
        if (sent >= uploadBudget.limit) { yield gpuDone(gl); sent = 0; }
        const part = Math.min(count, array.length - start);
        yield* room(part * array.BYTES_PER_ELEMENT);
        sent += CHUNK;
        // změna celého pole bez rozsahů: s naším rozsahem by ji three.js nenahrál, pošle se tedy všechno naráz
        const whole = a.version !== version && !a.updateRanges.length;
        // cizí rozsahy se nemažou: three.js je nahraje s naším dílem a smaže sám
        if (!whole) { a.addUpdateRange(start, part); a.needsUpdate = true; }
        draw();
        version = a.version;
        yield;
        if (whole) break;
      }
      complete = true;
    } finally {
      a.onUploadCallback = uploaded;
      // přerušeno nebo chyba: buffer je na kartě jen zčásti a three.js ho má za aktuální, příští kreslení ho musí nahrát celý
      if (!complete) { a.clearUpdateRanges(); a.needsUpdate = true; }
    }
    a.onUploadCallback();
  };
  try {
    if (!wholeAttributes) {
      yield inTarget(() => renderer.compileAsync(scene, camera)).catch(() => {});
      // první použití programu se ptá karty na výsledek překladu, i to až s prázdnou frontou
      yield gpuDone(gl);
      yield* room(probe.attributes.position.array.byteLength);
      draw();
      yield;
    }
    const seen = wholeAttributes ? new Set<THREE.BufferAttribute>() : null;
    for (const g of geometries) {
      // k atributům stačí neviditelný materiál: three.js je nahraje, ale nic nekreslí
      mesh.material = hidden;
      for (const a of Object.values(g.attributes)) {
        if (seen) {
          const attr = a as THREE.BufferAttribute;
          if (seen.has(attr) || isReleased(attr) || attr.array.byteLength < CHUNK) continue;
          seen.add(attr);
        }
        probe.setAttribute('upload', a);
        yield* upload(a as THREE.BufferAttribute);
      }
      probe.deleteAttribute('upload');
      if (!g.index || (wholeAttributes && (isReleased(g.index) || g.index.array.byteLength < CHUNK))) continue;
      mesh.material = shown;
      probe.setIndex(g.index);
      yield* upload(g.index);
      probe.setIndex(null);
    }
    // textury až nakonec: na jejich zpracování kartou by jinak čekal první dotaz na přeložený program
    for (const t of textures) { yield gpuDone(gl); while (!uploadBudget.takeAll()) yield Promise.resolve(); renderer.initTexture(t); yield; }
  } finally {
    // zrušení geometrie by smazalo i připojené buffery, zůstat smí jen vlastní poloha
    probe.deleteAttribute('upload');
    probe.setIndex(null);
    probe.dispose(); target.dispose();
  }
}

/**
 * Zapíše geometrii do evidence three.js ještě bez atributů, takže se nic nenahraje. Bez zápisu `dispose()` nesmaže
 * z karty nic, dokud se geometrie aspoň jednou sama nedostane do kreslení; se zápisem smaže to, co na kartě v tu chvíli
 * je, i po nahrávání přerušeném uprostřed, a zbytek se kvůli úklidu neposílá.
 */
export function registerGeometry(renderer: THREE.WebGLRenderer, geometry: THREE.BufferGeometry): void {
  const target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }), scene = new THREE.Scene(), material = new THREE.MeshBasicMaterial({ visible: false });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  const before = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel(), { attributes, index } = geometry;
  try {
    geometry.attributes = {};
    geometry.index = null;
    renderer.setRenderTarget(target);
    renderer.render(scene, new THREE.Camera());
  } finally {
    geometry.attributes = attributes;
    geometry.index = index;
    renderer.setRenderTarget(before, face, mip);
    material.dispose(); target.dispose();
  }
}

/** Nahraje geometrii po krocích tak, aby ji `dispose()` smazal z karty i po chybě uprostřed; po chybě ji zahoď. */
export async function uploadGeometry(renderer: THREE.WebGLRenderer, geometry: THREE.BufferGeometry, pause?: () => Promise<void>): Promise<void> {
  registerGeometry(renderer, geometry);
  await inSlices(uploadSteps(renderer, [geometry]), pause);
}
