// Výběr stromů pro hlavní průchod: jen ty, které mohou být v záběru. Seznam má rezervu na otočení a posun kamery,
// takže se při rozhlížení nesestavuje každý snímek. Čistá matematika, testy v tests/unit/treeView.test.ts.
import * as THREE from 'three';

/** o kolik se kamera může otočit (rad) a posunout (m), než se výběr sestaví znovu */
export const TURN = THREE.MathUtils.degToRad(8), MOVE = 6;
/** koruna sahá nejvýš tolik metrů od bodu `MID` nad patou; shader dlaždic stromy dál od záběru zahazuje také */
export const REACH = 20, MID = 9;
/** rezerva na zaokrouhlení a posun obrazu o zlomek pixelu (vyhlazování v Ultra) */
const SPARE = THREE.MathUtils.degToRad(0.4);
/**
 * Jak moc se smí změnit posun středu záběru (`projectionMatrix` [8] a [9]), než se výběr sestaví znovu.
 * Při 62° a 200 m je to asi 12 m, míň než rezerva `sees` (přes 30 m), takže plynulý `stepLens` výběr nepřepočítává každý snímek.
 */
export const SKEW = 0.1;

export class TreeView {
  private frustum = new THREE.Frustum();
  private at = new THREE.Vector3(Infinity, 0, 0);
  private world = new THREE.Matrix4();
  private zoom = [Infinity, Infinity];
  /** posun středu záběru (`projectionMatrix` [8] a [9]); bez něj by po `setViewOffset` zůstal starší výběr */
  private skew = [0, 0];
  private matrix = new THREE.Matrix4();

  /** zapamatuje si pohled kamery (matice musí být aktuální) */
  set(camera: THREE.PerspectiveCamera): void {
    this.world.copy(camera.matrixWorld);
    this.at.setFromMatrixPosition(this.world);
    const p = camera.projectionMatrix.elements;
    this.zoom = [p[0], p[5]];
    this.skew = [p[8], p[9]];
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  }

  /** platí výběr i pro tuto kameru? (jiná kamera, třeba odraz nebo stín, má vlastní směr nebo polohu) */
  covers(camera: THREE.Camera): boolean {
    if (!(camera as THREE.PerspectiveCamera).isPerspectiveCamera) return false;
    const a = this.world.elements, b = camera.matrixWorld.elements, p = camera.projectionMatrix.elements;
    // užší záběr (přiblížení) se do výběru vejde, širší ne
    if (p[0] < this.zoom[0] * 0.999 || p[5] < this.zoom[1] * 0.999) return false;
    if (Math.abs(p[8] - this.skew[0]) > SKEW || Math.abs(p[9] - this.skew[1]) > SKEW) return false;
    if ((a[12] - b[12]) ** 2 + (a[13] - b[13]) ** 2 + (a[14] - b[14]) ** 2 > MOVE * MOVE) return false;
    let trace = 0;
    for (const i of [0, 1, 2, 4, 5, 6, 8, 9, 10]) trace += a[i] * b[i];
    return trace >= 1 + 2 * Math.cos(TURN);
  }

  /** může být koule vidět z některého pohledu, pro který výběr platí? */
  sees(x: number, y: number, z: number, r: number): boolean {
    // Otočení o úhel t posune bod ve vzdálenosti d vůči rovině záběru nejvýš o d · sin t.
    const { planes } = this.frustum, d = Math.hypot(x - this.at.x, y - this.at.y, z - this.at.z);
    const slack = r + MOVE + (d + MOVE) * Math.sin(TURN + SPARE);
    for (let i = 0; i < 4; i++) {
      const { normal: n, constant } = planes[i];
      if (n.x * x + n.y * y + n.z * z + constant < -slack) return false;
    }
    return true;
  }
}
