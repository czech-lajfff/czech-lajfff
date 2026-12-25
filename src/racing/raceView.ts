// Věci, které k nočním závodům patří jen na obraz (#1144): otevřené kapoty na srazu a značka dalšího bodu.
// Vozy otevírací kapotu nemají, proto je to samostatná deska nad tmavým motorovým prostorem (jeden draw call na sraz).
import * as THREE from 'three';
import { BODY_SPECS } from '../vehicles/carSpecs';
import { applyLampLight } from '../world/lampLight';
import type { MeetCar } from './raceLayout';

/** nad zavřenou kapotou, která pod deskou zůstává */
const LIFT = 0.025;
const OPEN = 0.95;

class Builder {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  /** čtyřúhelník proti směru hodin při pohledu z líce */
  quad(p: readonly THREE.Vector3[], c: THREE.Color): void {
    for (const i of [0, 1, 2, 0, 2, 3]) { this.pos.push(p[i].x, p[i].y, p[i].z); this.col.push(c.r, c.g, c.b); }
  }
}

/** auta stojí na zemi `ground`; výsledek je jedna geometrie ve světě */
export function openHoods(cars: readonly MeetCar[], ground: (x: number, z: number) => number): THREE.BufferGeometry {
  const b = new Builder(), m = new THREE.Matrix4(), dark = new THREE.Color('#14161a'), block = new THREE.Color('#3c4148'), lid = new THREE.Color('#5a5f66');
  for (const car of cars) {
    if (!car.open) continue;
    const s = BODY_SPECS[car.body], shape = s.shape, front = s.length / 2 - 0.12, back = s.length / 2 - shape.hood + 0.06, w = s.width / 2 - 0.16;
    m.makeRotationY(car.h).setPosition(car.x, ground(car.x, car.z), car.z);
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(m);
    const yf = shape.hoodFront + LIFT, yb = shape.belt + LIFT, mid = (front + back) / 2, ym = (yf + yb) / 2;
    b.quad([v(-w, yf, front), v(w, yf, front), v(w, yb, back), v(-w, yb, back)], dark);
    // motor: nízký kvádr uprostřed, vidět je shora a zepředu
    const e = w * 0.55, d = (front - back) * 0.28, top = ym + 0.05;
    b.quad([v(-e, top, mid + d), v(e, top, mid + d), v(e, top, mid - d), v(-e, top, mid - d)], block);
    b.quad([v(-e, ym - 0.05, mid + d), v(e, ym - 0.05, mid + d), v(e, top, mid + d), v(-e, top, mid + d)], block);
    // zvednutá kapota se otáčí kolem paty čelního skla; líc má barvu laku, rub je tmavě šedý
    const len = front - back, zt = back + Math.cos(OPEN) * len, yt = yb + Math.sin(OPEN) * len, paint = new THREE.Color(car.color);
    const a = [v(-w, yb, back), v(w, yb, back), v(w * 0.94, yt, zt), v(-w * 0.94, yt, zt)];
    b.quad([a[3], a[2], a[1], a[0]], lid);
    const n = new THREE.Vector3(0, Math.cos(OPEN), -Math.sin(OPEN)).multiplyScalar(0.02).transformDirection(m).multiplyScalar(0.02);
    b.quad(a.map((p) => p.clone().add(n)), paint);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  g.computeVertexNormals();
  return g;
}

export function hoodMesh(cars: readonly MeetCar[], ground: (x: number, z: number) => number): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.25 });
  applyLampLight(mat, 'object');
  const mesh = new THREE.Mesh(openHoods(cars, ground), mat);
  mesh.name = 'race-hoods';
  mesh.receiveShadow = true;
  return mesh;
}

/** Dvě svislé světlice po stranách vozovky (kontrolní bod, cíl) nebo rám místa na startu. */
export class RaceMarker {
  readonly group = new THREE.Group();
  private readonly mat = new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
  private readonly gate: THREE.Mesh;
  private readonly box: THREE.Mesh;

  constructor(scene: THREE.Scene) {
    const pole = (x: number) => [[x - 0.09, 0, x + 0.09, 2.6]];
    this.gate = new THREE.Mesh(strips([...pole(-1), ...pole(1)]), this.mat);
    // rám 2,4 × 5,2 m na vozovce
    this.box = new THREE.Mesh(strips([[-1.2, -2.6, -1.08, 2.6], [1.08, -2.6, 1.2, 2.6], [-1.2, 2.48, 1.2, 2.6]]).rotateX(Math.PI / 2), this.mat);
    this.group.name = 'race-marker';
    this.group.add(this.gate, this.box);
    this.group.visible = false;
    scene.add(this.group);
  }

  showGate(x: number, y: number, z: number, h: number, half: number, finish: boolean): void {
    this.group.visible = this.gate.visible = true; this.box.visible = false;
    this.group.position.set(x, y, z); this.group.rotation.y = h;
    this.gate.scale.x = half;
    this.mat.color.setHex(finish ? 0x7be08a : 0xffb347);
  }
  showSlot(x: number, y: number, z: number, h: number): void {
    this.group.visible = this.box.visible = true; this.gate.visible = false;
    this.group.position.set(x, y + 0.06, z); this.group.rotation.y = h;
    this.mat.color.setHex(0xffb347);
  }
  hide(): void { this.group.visible = false; }
  dispose(): void { this.group.removeFromParent(); this.gate.geometry.dispose(); this.box.geometry.dispose(); this.mat.dispose(); }
}

/** obdélníky v rovině xy */
function strips(r: readonly number[][]): THREE.BufferGeometry {
  const p: number[] = [];
  for (const [x0, y0, x1, y1] of r) p.push(x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y0, 0, x1, y1, 0, x0, y1, 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  return g;
}
