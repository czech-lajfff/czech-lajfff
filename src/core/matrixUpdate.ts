import * as THREE from 'three';

/**
 * Aktualizace světových matic jen ve viditelných podstromech.
 *
 * Výchozí `Object3D.updateMatrixWorld` prochází celý graf scény včetně skrytých objektů (zaparkovaná auta,
 * vozy MHD mimo provoz, vzdálené dlaždice). Ve scéně je ~2 700 objektů, viditelných zhruba čtvrtina, a průchod
 * stál ~1,5–2 ms CPU na snímek. Renderer ani stínový průchod skryté objekty nekreslí, takže jejich matice
 * nepotřebují; skrytý potomek dostane `matrixWorldNeedsUpdate`, aby se po zobrazení přepočítal i tehdy,
 * když se mezitím pohnul rodič.
 *
 * Kód, který čte `matrixWorld` skrytého objektu, si ho musí aktualizovat sám (`updateWorldMatrix`,
 * `getWorldPosition` to dělají).
 */
export function updateVisibleMatrixWorld(o: THREE.Object3D, force: boolean): void {
  if (o.matrixAutoUpdate) o.updateMatrix();
  if (o.matrixWorldNeedsUpdate || force) {
    if (o.matrixWorldAutoUpdate) {
      if (o.parent === null) o.matrixWorld.copy(o.matrix);
      else o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix);
    }
    o.matrixWorldNeedsUpdate = false;
    force = true;
  }
  const ch = o.children;
  for (let i = 0, n = ch.length; i < n; i++) {
    const c = ch[i];
    if (!c.visible) {
      if (force) c.matrixWorldNeedsUpdate = true;
      continue;
    }
    // třídy s vlastní updateMatrixWorld (kamera, SkinnedMesh) necháme na three.js
    if (c.updateMatrixWorld !== baseUpdate) c.updateMatrixWorld(force);
    else updateVisibleMatrixWorld(c, force);
  }
}

const baseUpdate = THREE.Object3D.prototype.updateMatrixWorld;

/** nahradí updateMatrixWorld kořene (scény) verzí, která přeskakuje skryté podstromy */
export function useVisibleMatrixUpdate(root: THREE.Object3D): void {
  root.updateMatrixWorld = function (this: THREE.Object3D, force?: boolean) { updateVisibleMatrixWorld(this, force ?? false); };
}
