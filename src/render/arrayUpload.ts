// Pole textur Ultra (fasády, země, stromy, kámen památek) three.js jinak nahraje celé při prvním kreslení.
// Tady jde na kartu po vrstvách, ještě než je materiál použije. Bez vykreslovače (testy v Node) se nic nemění.
import type { DataArrayTexture, WebGLRenderer } from 'three';
import { uploadBudget } from '../core/uploadBudget';

interface Slice {
  texture: DataArrayTexture;
  layer: number;
  done: () => void;
  fail: (error: unknown) => void;
}

let renderer: WebGLRenderer | null = null;
const pending: Slice[] = [];
/** Map, ne WeakMap: `resetArrayUploads` musí záznam smazat, jinak další zařazení vrátí starý splněný příslib. */
const waiting = new Map<DataArrayTexture, Promise<void>>();
/** Hotová pole: další `queueArrayUpload` jen vrátí splněný příslib. Maže jen reset nebo `dispose`. */
let uploaded = new WeakSet<DataArrayTexture>();

/** jen testy: vrátí nahrávání do stavu bez vykreslovače */
export function unbindArrayUpload(): void { renderer = null; resetArrayUploads(); }

/** Hra předá vykreslovač hned po jeho založení. */
export function bindArrayUpload(next: WebGLRenderer): void { renderer = next; }

const layerBytes = (t: DataArrayTexture): number => t.image.width * t.image.height * 4;

const contextLost = (): boolean => {
  try { return !!renderer?.getContext().isContextLost(); } catch { return true; }
};

const finish = (job: Slice, stored: boolean): void => {
  job.texture.userData.sliceUpload = false;
  waiting.delete(job.texture);
  if (stored) uploaded.add(job.texture);
  job.done();
};

const drop = (texture: DataArrayTexture): void => {
  uploaded.delete(texture);
  const i = pending.findIndex((job) => job.texture === texture);
  if (i < 0) { waiting.delete(texture); return; }
  const [job] = pending.splice(i, 1);
  finish(job, false);
};

/** Mipmapy až po poslední vrstvě; `mipmapsAutoUpdate` je v klíči textury, proto se během života nemění.
 * `initTexture` texturu odváže, proto ji znovu naváže `state`, ne holé `gl.bindTexture`. */
const mipmaps = (texture: DataArrayTexture): void => {
  if (!texture.generateMipmaps || !renderer) return;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const webglTexture = (renderer.properties.get(texture) as { __webglTexture?: WebGLTexture }).__webglTexture;
  if (!webglTexture) throw new Error(`Chybí textura pro mipmapy: ${texture.name}`);
  renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, webglTexture);
  try { gl.generateMipmap(gl.TEXTURE_2D_ARRAY); } finally { renderer.state.unbindTexture(); }
};

/**
 * Zařadí pole k nahrání po vrstvách. `version` zůstane 0, dokud pumpa nepošle první vrstvu:
 * `needsUpdate = false` verzi nesníží a kreslení by jinak poslalo celé pole naráz.
 */
function queueOne(texture: DataArrayTexture): Promise<void> {
  if (uploaded.has(texture)) return Promise.resolve();
  const known = waiting.get(texture);
  if (known) return known;
  if (!renderer) {
    texture.needsUpdate = true;
    return Promise.resolve();
  }
  texture.clearLayerUpdates();
  (texture as { version: number }).version = 0;
  texture.userData.sliceUpload = true;
  // klíč textury v three.js; po prvním nahrání už neměnit
  texture.mipmapsAutoUpdate = false;
  const disposed = () => { texture.removeEventListener('dispose', disposed); drop(texture); };
  texture.addEventListener('dispose', disposed);
  const done = new Promise<void>((resolve, reject) => {
    pending.push({ texture, layer: 0, done: resolve, fail: reject });
  });
  waiting.set(texture, done);
  return done;
}

/** Materiál potřebuje všechna pole. Při chybě zahodíme i hotovou nebo dosud čekající druhou mapu. */
export async function queueArrayUpload(...textures: DataArrayTexture[]): Promise<void> {
  try {
    await Promise.all(textures.map(queueOne));
  } catch (error) {
    for (const texture of textures) texture.dispose();
    throw error;
  }
}

/** Jednou za snímek: pošle další vrstvy, dokud stačí rozpočet nahrávání. Volá smyčka hry i úvodní obrazovka. */
export function pumpArrayUploads(): void {
  if (!renderer) return;
  if (contextLost()) { resetArrayUploads(); return; }
  while (pending.length) {
    const job = pending[0], { texture } = job;
    if (!uploadBudget.take(layerBytes(texture))) return;
    const last = job.layer + 1 >= texture.image.depth;
    texture.addLayerUpdate(job.layer);
    texture.needsUpdate = true;
    try {
      renderer.initTexture(texture);
      job.layer++;
      if (!last) return;
      mipmaps(texture);
      texture.userData.sliceUpload = false;
      texture.onUpdate?.(texture);
    } catch (error) {
      pending.shift();
      waiting.delete(texture);
      texture.userData.sliceUpload = false;
      job.fail(error);
      return;
    }
    pending.shift();
    finish(job, true);
  }
}

/** Po vypnutí Ultra nebo ztrátě grafiky zahodí rozdělané nahrávání a smaže čekající přísliby. */
export function resetArrayUploads(): void {
  for (const job of pending) finish(job, false);
  pending.length = 0;
  waiting.clear();
  uploaded = new WeakSet();
}
