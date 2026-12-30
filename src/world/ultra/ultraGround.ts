// Doplněk Ultra „země“: povrchy a kusy shaderu pro silnice (RoadMeshes.ts) a terén (Terrain.ts).
import type { DataArrayTexture, IUniform } from 'three';
import { addCurbs, freeEnds } from './curbs';
import { GROUND_SURFACES, groundGlsl } from './groundShader';
import { loadSurfaceStack } from './surfaceArrays';
import { pitchUniforms } from '../pitchMarks';
import { pitchCommon, pitchGround, pitchLinesOver } from './pitchShader';
import { printUniforms, treadUniforms } from '../groundTread';

const glsl = { ...groundGlsl, pitchCommon, pitchGround, pitchLinesOver };
export interface GroundKit { glsl: typeof glsl; uniforms: Record<string, IUniform>; curbs: { addCurbs: typeof addCurbs; freeEnds: typeof freeEnds }; release: () => void }

let stack: Promise<DataArrayTexture> | undefined;
const holders = new Set<object>();
/**
 * Sdílený uniform pro všechny materiály, které čtou pole povrchů země. Mezipaměť programů three.js
 * nevolá `onBeforeCompile` znovu, takže po uvolnění a novém složení pole se díky stejnému objektu
 * aktualizuje i původní materiál a `probe` a nikdy nenahrají zlikvidovanou texturu.
 */
export const groundUniform: IUniform<DataArrayTexture | null> = { value: null };
/** pole povrchů země; sdílí ho i nábřežní zdi (quay.ts). Neúspěšné stažení se příště zkusí znovu. */
export const groundStack = (): Promise<DataArrayTexture> => (stack ??= (() => {
  const next = loadSurfaceStack(GROUND_SURFACES).then((t) => {
    if (stack === next) groundUniform.value = t;
    return t;
  }, (e: unknown) => {
    if (stack === next) stack = undefined;
    throw e;
  });
  return next;
})());

/**
 * Přihlásí odběratele společného pole povrchů země a vrátí idempotentní `release()` pro toto konkrétní načtení.
 * Při selhání `groundStack()` se držení hned uvolní, aby pole nezůstalo trvale zamčené.
 */
export async function acquireGroundStack(): Promise<{ texture: DataArrayTexture; release: () => void }> {
  const token = {};
  holders.add(token);
  let released = false;
  const release = (): void => {
    if (released) return;
    released = true;
    releaseGroundStack(token);
  };
  try {
    return { texture: await groundStack(), release };
  } catch (e) {
    release();
    throw e;
  }
}

/**
 * Po delším vypnutí odběratele zruší jeho držení. Společné pole z karty se uvolní, jakmile ho nedrží
 * žádný načtený kit (země, mosty, kryt mostu, nábřeží). CPU data už `uploadOnce` zahodil, další zapnutí
 * ho proto znovu složí ze stažených obrázků.
 */
export function releaseGroundStack(owner?: object): void {
  if (owner !== undefined) holders.delete(owner);
  if (holders.size > 0) return;
  const pending = stack;
  if (!pending) return;
  stack = undefined;
  groundUniform.value = null;
  void pending.then((t) => t.dispose(), () => {});
}

export async function loadGroundKit(): Promise<GroundKit> {
  const { release } = await acquireGroundStack();
  return { glsl, uniforms: { uGnd: groundUniform, ...treadUniforms, ...printUniforms, ...pitchUniforms }, curbs: { addCurbs, freeEnds }, release };
}
