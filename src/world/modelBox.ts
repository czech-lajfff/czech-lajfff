import * as THREE from 'three';

/**
 * Obálka vlastního modelu památky ve světě: natočený kvádr od země po nejvyšší bod (`top`, světová výška).
 * Kolize modelu končí většinou u okapu, helmici ani fiály nevidí (Prašná brána: kolize do 15 m, vrchol 61 m).
 */
export interface ModelBox { x: number; z: number; a: number; x0: number; x1: number; z0: number; z1: number; top: number }

/** `group` = model ve vlastním rámci, ještě neumístěný; `a` = úhel jeho osy x ve světě, `origin` = výška paty */
export function modelBox(group: THREE.Object3D, x: number, origin: number, z: number, a: number): ModelBox {
  const { min, max } = new THREE.Box3().setFromObject(group);
  return { x, z, a, x0: min.x, x1: max.x, z0: min.z, z1: max.z, top: origin + max.y };
}

/** O kolik podrobný model v Ultra přesahuje běžný o víc než 2 m (m v osách modelu); menší přesahy pokryje odstup kamery. */
const ULTRA_REACH: Record<string, Partial<Record<'x0' | 'x1' | 'z0' | 'z1' | 'top', number>>> = {
  czernin: { top: 7.6 }, holyCrossSaints: { top: 4 }, mikulasOldTown: { z1: 3.4 }, vitusNorth: { z0: 12.4 }, wallenstein: { x1: 3.6 },
};
/** obálka běžného modelu památky `key` zvětšená tak, aby se do ní vešla i jeho podoba v Ultra */
export function ultraBox(key: string, b: ModelBox): ModelBox {
  const r = ULTRA_REACH[key];
  return r ? { ...b, x0: b.x0 - (r.x0 ?? 0), x1: b.x1 + (r.x1 ?? 0), z0: b.z0 - (r.z0 ?? 0), z1: b.z1 + (r.z1 ?? 0), top: b.top + (r.top ?? 0) } : b;
}

/** Je bod v obálce některé památky zvětšené o `gap` do stran i nahoru? */
export function nearModel(boxes: Iterable<ModelBox>, p: { readonly x: number; readonly y: number; readonly z: number }, gap: number): boolean {
  for (const b of boxes) {
    if (p.y > b.top + gap) continue;
    const c = Math.cos(b.a), s = Math.sin(b.a), dx = p.x - b.x, dz = p.z - b.z, u = dx * c + dz * s, v = dz * c - dx * s;
    if (u > b.x0 - gap && u < b.x1 + gap && v > b.z0 - gap && v < b.z1 + gap) return true;
  }
  return false;
}
