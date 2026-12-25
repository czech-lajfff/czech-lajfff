// Denní a noční varianta programu (#207): domy, vzdálené bloky, zem a silnice vyplňují obraz a noční výpočty (reflektory,
// lampy, rozsvícená okna) by v jejich shaderu stály čas i v poledne, kdy nic nepřidají. Kód obalený `nightOnly` se ve
// dne vůbec nepřeloží. Obě varianty se připraví při načítání (Game.preload), přepnutí za soumraku jen vymění hotový program.
import type { MeshLambertMaterial, MeshStandardMaterial } from 'three';

type LitMaterial = MeshStandardMaterial | MeshLambertMaterial;
type Variant = LitMaterial & { defines: Record<string, string> };

const materials = new Set<Variant>();
let night = false;

/** materiál s dvěma variantami (volat před první kompilací); ostatní materiály mají noční kód stále */
export function withNightVariant(material: LitMaterial): void {
  const mat = material as Variant;
  mat.defines = { ...mat.defines, NIGHT_VARIANT: '' };
  if (night) mat.defines.NIGHT_ON = '';
  materials.add(mat);
}

/** část shaderu jen pro noc */
export const nightOnly = (glsl: string): string => `\n#if defined(NIGHT_ON) || !defined(NIGHT_VARIANT)\n${glsl}\n#endif\n`;

export const isNightVariant = (): boolean => night;

/** přepne varianty; vrací true, když se změnily */
export function setNightVariant(on: boolean): boolean {
  if (on === night) return false;
  night = on;
  for (const m of materials) {
    if (on) m.defines.NIGHT_ON = ''; else delete m.defines.NIGHT_ON;
    m.needsUpdate = true;
  }
  return true;
}
