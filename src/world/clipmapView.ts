import * as THREE from 'three';

/** o kolik se smí kamera otočit a posunout, než se výběr přepočítá (rezerva je součástí výběru) */
export const TURN_SLACK = THREE.MathUtils.degToRad(10), MOVE_SLACK = 12;
/** širší výseč už za výběr nestojí a dvě poloroviny by ji nepopsaly */
const MAX_HALF = THREE.MathUtils.degToRad(82);

/** vodorovný průmět záběru: vrchol, směr osy (atan2(x, z)) a poloviční úhel */
export interface ViewCone { x: number; z: number; yaw: number; half: number }

const corner = new THREE.Vector3();
/**
 * Výseč, do které se vejde celý záběr bez ohledu na výšku terénu; null při pohledu příliš dolů nebo nahoru,
 * kdy obraz zasahuje i za kameru. Paprsky uvnitř záběru jsou kladné kombinace rohových, takže stačí čtyři rohy.
 */
export function viewCone(camera: THREE.PerspectiveCamera, out: ViewCone): ViewCone | null {
  const e = camera.matrixWorld.elements;
  if (Math.hypot(e[8], e[10]) < 0.05) return null;
  out.x = e[12]; out.z = e[14]; out.yaw = Math.atan2(-e[8], -e[10]); out.half = 0;
  for (let i = 0; i < 4; i++) {
    // směr rohu ve světě; bod na dálku 1 podle projekce (platí i pro posunutý střed obrazu)
    corner.set(i & 1 ? 1 : -1, i & 2 ? 1 : -1, 0).applyMatrix4(camera.projectionMatrixInverse);
    const x = e[0] * corner.x + e[4] * corner.y + e[8] * corner.z, z = e[2] * corner.x + e[6] * corner.y + e[10] * corner.z;
    const a = Math.atan2(x, z) - out.yaw;
    out.half = Math.max(out.half, Math.abs(Math.atan2(Math.sin(a), Math.cos(a))));
  }
  return out.half < MAX_HALF - TURN_SLACK ? out : null;
}

/**
 * Zapíše do `index` od místa `at` trojúhelníky z prvních `end` indexů, které zasahují do výseče rozšířené o rezervy.
 * Vynechá jen ty, které leží celé za jednou její stranou; výšky se neuplatní, shader hýbe vrcholy jen svisle.
 */
export function selectInCone(index: Uint16Array | Uint32Array, end: number, at: number, position: ArrayLike<number>, cone: ViewCone, center: { x: number; y: number }, scale: number, side: Uint8Array): number {
  const h = cone.half + TURN_SLACK, l = cone.yaw + h, r = cone.yaw - h;
  // normály obou stran dovnitř výseče
  const lx = -Math.cos(l), lz = Math.sin(l), rx = Math.cos(r), rz = -Math.sin(r);
  const ox = center.x - cone.x, oz = center.y - cone.z;
  for (let v = 0, k = 0; k < position.length; v++, k += 3) {
    const x = position[k] * scale + ox, z = position[k + 2] * scale + oz;
    side[v] = (x * lx + z * lz < -MOVE_SLACK ? 1 : 0) | (x * rx + z * rz < -MOVE_SLACK ? 2 : 0);
  }
  let n = at;
  for (let t = 0; t < end; t += 3) {
    const a = index[t], b = index[t + 1], c = index[t + 2];
    if (side[a] & side[b] & side[c]) continue;
    index[n] = a; index[n + 1] = b; index[n + 2] = c; n += 3;
  }
  return n - at;
}

/**
 * Síť terénu jen v záběru hlavní kamery. Druhá polovina indexu drží výběr, první zůstává celá: tu kreslí každá jiná
 * kamera (odraz v řece, výhled z okna) i pohled z výšky dolů. Pořád jeden draw call.
 */
export class ClipmapView {
  /** kamera, pro kterou se vybírá; bez ní se kreslí vše */
  camera: THREE.Camera | null = null;
  private cone: ViewCone = { x: 0, z: 0, yaw: 0, half: 0 };
  private now: ViewCone = { x: 0, z: 0, yaw: 0, half: 0 };
  private for: THREE.BufferGeometry | null = null;
  private side = new Uint8Array(0);
  private count = 0;
  private end = -1;
  private full = 0;
  private center = new THREE.Vector2(NaN, NaN);
  private scale = 0;

  /** geometrie pro kreslení: stejné vrcholy, index s místem pro výběr; `geo` zůstane beze změny */
  static wrap(geo: THREE.BufferGeometry): THREE.BufferGeometry {
    const src = geo.index!.array as Uint16Array | Uint32Array, out = new THREE.BufferGeometry();
    const index = new (src.constructor as Uint16ArrayConstructor)(src.length * 2);
    index.set(src);
    for (const name in geo.attributes) out.setAttribute(name, geo.attributes[name]);
    out.setIndex(new THREE.BufferAttribute(index, 1).setUsage(THREE.DynamicDrawUsage));
    out.boundingSphere = geo.boundingSphere;
    out.userData = { ...geo.userData, whole: src.length };
    return out;
  }

  /** těsně před kreslením: rozsah pro tuhle kameru (index se na GPU nahraje až potom) */
  before(geo: THREE.BufferGeometry, camera: THREE.Camera, center: THREE.Vector2, scale: number): void {
    this.full = geo.drawRange.count;
    if (camera !== this.camera || !(camera instanceof THREE.PerspectiveCamera) || !viewCone(camera, this.now)) return;
    const c = this.cone, now = this.now, turn = Math.atan2(Math.sin(now.yaw - c.yaw), Math.cos(now.yaw - c.yaw));
    const whole = geo.userData.whole as number;
    // výseč se musí vejít do vybrané i s posunem; při velkém zúžení (dalekohled) vybrat znovu
    if (this.for !== geo || this.end !== this.full || this.scale !== scale || !this.center.equals(center)
      || Math.abs(turn) + now.half - c.half > TURN_SLACK || c.half - now.half > 2 * TURN_SLACK || Math.hypot(now.x - c.x, now.z - c.z) > MOVE_SLACK) {
      const index = geo.index!, position = geo.getAttribute('position').array;
      if (this.side.length < position.length / 3) this.side = new Uint8Array(position.length / 3);
      this.count = selectInCone(index.array as Uint16Array, this.full, whole, position, now, center, scale, this.side);
      index.clearUpdateRanges(); index.addUpdateRange(whole, this.count); index.needsUpdate = true;
      Object.assign(c, now); this.for = geo; this.end = this.full; this.scale = scale; this.center.copy(center);
    }
    geo.setDrawRange(whole, this.count);
  }

  /** ostatní čtou rozsah celé sítě */
  after(geo: THREE.BufferGeometry): void { geo.setDrawRange(0, this.full); }
}
