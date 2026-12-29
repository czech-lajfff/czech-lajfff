import type { DataArrayTexture, DataTexture } from 'three';

/** místo dat zbude čtení, které skončí chybou se jménem textury: `null` by three.js bez hlášení nahrálo jako černou plochu */
function release(level: object, name: string): void {
  Object.defineProperty(level, 'data', { configurable: true, get(): never { throw new Error(`${name}: data textury už jsou jen na grafické kartě (render/uploadOnce.ts)`); } });
}

/**
 * Zdrojová data textury po prvním nahrání na kartu uvolní; rozměry zůstanou, three.js je dál čte. Jen pro textury, které
 * se už nemění (`needsUpdate`), neklonují ani neuvolňují přes `dispose`: podruhé by nebylo co nahrát.
 * Ztrátě kontextu to nevadí, simulace po ní uloží postup a načte stránku znovu (`Game.crash`).
 */
export function uploadOnce<T extends DataTexture | DataArrayTexture>(texture: T): T {
  const name = texture.name || 'textura';
  texture.onUpdate = () => {
    // pole Ultra se nahrává po vrstvách: data musí zůstat, dokud neodejde poslední
    if (texture.userData.sliceUpload) return;
    texture.onUpdate = null;
    release(texture.image as object, name);
    for (const level of texture.mipmaps ?? []) release(level as object, name);
  };
  return texture;
}
