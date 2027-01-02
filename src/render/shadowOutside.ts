import { Box3, Frustum, Matrix4, type Mesh } from 'three';

const frustum = new Frustum(), matrix = new Matrix4();

/**
 * Síť bez cullingu s částmi daleko od sebe (jezy po celém městě) se do stínové mapy kreslí, i když z ní ve výřezu
 * stínové kamery nic není. Leží-li všechny kreslené části (`shown`, obálky v souřadnicích sítě) mimo výřez, nemá
 * stínový průchod žádný trojúhelník. Trojúhelník mimo výřez se nerasterizuje, stínová mapa je proto stejná.
 * Po chybě snímku nemusí přijít `onAfterShadow`: rozsah se vrací i před hlavním průchodem, a jen pokud je stále
 * vynulovaný. Rozsah nastavený mezitím jinde platí.
 */
export function skipShadowOutside(mesh: Mesh, boxes: readonly Box3[], shown: () => readonly [from: number, to: number]): void {
  let hidden: number | undefined;
  const restore = () => {
    if (hidden === undefined) return;
    if (mesh.geometry.drawRange.count === 0) mesh.geometry.drawRange.count = hidden;
    hidden = undefined;
  };
  mesh.onBeforeShadow = (_renderer, _scene, _camera, light) => {
    restore();
    matrix.multiplyMatrices(light.projectionMatrix, light.matrixWorldInverse).multiply(mesh.matrixWorld);
    frustum.setFromProjectionMatrix(matrix);
    const [from, to] = shown();
    for (let i = from; i < to; i++) if (frustum.intersectsBox(boxes[i])) return;
    hidden = mesh.geometry.drawRange.count;
    mesh.geometry.drawRange.count = 0;
  };
  mesh.onAfterShadow = restore;
  mesh.onBeforeRender = restore;
}
