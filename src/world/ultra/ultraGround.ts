// Doplněk Ultra „země“: povrchy a kusy shaderu pro silnice (RoadMeshes.ts) a terén (Terrain.ts).
import type { DataArrayTexture, IUniform } from 'three';
import { ultraMode } from '../../render/ultraMode';
import { addCurbs, freeEnds } from './curbs';
import { GROUND_SURFACES, groundGlsl } from './groundShader';
import { loadSurfaceStack } from './surfaceArrays';
import { pitchUniforms } from '../pitchMarks';
import { pitchCommon, pitchGround, pitchLinesOver } from './pitchShader';
import { printUniforms, treadUniforms } from '../groundTread';

const glsl = { ...groundGlsl, pitchCommon, pitchGround, pitchLinesOver };
export interface GroundKit { glsl: typeof glsl; uniforms: Record<string, IUniform>; curbs: { addCurbs: typeof addCurbs; freeEnds: typeof freeEnds } }

let stack: Promise<DataArrayTexture> | undefined;
/** pole povrchů země; sdílí ho i nábřežní zdi (quay.ts). Neúspěšné stažení se příště zkusí znovu. */
export const groundStack = (): Promise<DataArrayTexture> => (stack ??= loadSurfaceStack(GROUND_SURFACES).catch((e: unknown) => { stack = undefined; throw e; }));

/**
 * Po delším vypnutí země i nábřeží uvolní společné pole z karty. CPU data už `uploadOnce` zahodil, další zapnutí
 * ho proto znovu složí ze stažených obrázků. Dokud zem nebo nábřeží běží, pole zůstane.
 */
export function releaseGroundStack(): void {
  if (ultraMode.has('ground') || ultraMode.has('water')) return;
  const pending = stack;
  if (!pending) return;
  stack = undefined;
  void pending.then((t) => t.dispose(), () => {});
}

export async function loadGroundKit(): Promise<GroundKit> {
  return { glsl, uniforms: { uGnd: { value: await groundStack() }, ...treadUniforms, ...printUniforms, ...pitchUniforms }, curbs: { addCurbs, freeEnds } };
}
