// Ruské kolo za chodu: jedna dávka (nohy s nástupištěm, otáčivé kolo a gondoly, které zůstávají svisle), pomalé
// otáčení a podrobnost podle vzdálenosti a úrovně Ultra. Tvar je ve wheelModel.ts.
import * as THREE from 'three';
import { ColorBatch } from '../world/colorBatch';
import type { CarouselView } from './Carousel';
import { fairMaterial } from './fairMaterial';
import { GONDOLA, GONDOLA_COLORS, type GondolaDetail, gondolaGeometry, type WheelDetail, WHEEL, wheelRotor, wheelStand } from './wheelModel';

/** plná rychlost (rad/s): otáčka za 78 s */
export const WHEEL_SPEED = 0.08;
const SPIN_UP = 0.02;
const CARS = GONDOLA_COLORS.map((_, i) => `car${i}`);
const GONDOLA_NEAR = 14, BODY_NEAR = 60;
/** odkud stačí gondola bez výbavy (m); zpět se vrací o desetinu blíž, aby na hranici neproblikávala */
const GONDOLA_FAR = 110;

export class FerrisWheel {
  readonly object = new THREE.Group();
  turn = 0;
  speed = WHEEL_SPEED;
  /** jízda hráče drží kolo v chodu i po zavírací době; null = veřejný provoz */
  run: boolean | null = null;
  private readonly batch: ColorBatch;
  private readonly shader = fairMaterial({
    key: 'wheel', snowY: 0, grow: 0.16,
    // věnec žárovek a paprsky; nohy a nástupiště osvětlí nejnižší oblouk a řada světel na soklu
    lamp: `vec2 c = vec2(p.x, p.y - ${WHEEL.hubY.toFixed(1)});
  float r = max(length(c), 0.01);
  vec2 d = c / r;
  float side = p.z < 0.0 ? -1.8 : 1.8;
  return 1.1 * fairLamp(p, n, d.x * ${WHEEL.r.toFixed(1)}, ${WHEEL.hubY.toFixed(1)} + d.y * ${WHEEL.r.toFixed(1)}, side)
    + 0.6 * fairLamp(p, n, d.x * min(r, 12.5), ${WHEEL.hubY.toFixed(1)} + d.y * min(r, 12.5), side)
    + 0.7 * fairLamp(p, n, clamp(p.x, -5.4, 5.4), 1.0, p.z < 0.0 ? -3.0 : 3.0);`,
  });
  private readonly geometry = new Map<string, number>();
  private readonly stand: number;
  private readonly rotor: number;
  private readonly cars: number[];
  private readonly m = new THREE.Matrix4();
  private readonly at = new THREE.Vector3();
  private readonly hook = new THREE.Vector3();
  private clock = 0;
  private far = false;

  constructor(x: number, y: number, z: number) {
    this.object.name = 'fair-wheel';
    this.object.position.set(x, y, z);
    this.batch = new ColorBatch(this.shader.material, { name: 'fair-wheel-batch', instances: 24, vertices: 32768, indices: 49152 });
    this.object.add(this.batch.mesh);
    this.stand = this.batch.addInstance(this.shape('stand', 1), this.m.identity());
    this.rotor = this.batch.addInstance(this.shape('rotor', 1), this.m);
    this.cars = Array.from({ length: WHEEL.gondolas }, (_, i) => this.batch.addInstance(this.shape(`car${i % GONDOLA_COLORS.length}`, 1), this.m));
    this.pose();
  }

  private shape(name: string, detail: GondolaDetail): number {
    const key = `${name}:${detail}`;
    let id = this.geometry.get(key);
    if (id === undefined) {
      const geo = name === 'stand' ? wheelStand(detail as WheelDetail) : name === 'rotor' ? wheelRotor(detail as WheelDetail) : gondolaGeometry(GONDOLA_COLORS[+name.slice(3)], detail);
      id = this.batch.addGeometry(geo);
      geo.dispose();
      this.geometry.set(key, id);
    }
    return id;
  }

  private prepare(): boolean {
    for (const name of ['stand', 'rotor', ...CARS]) if (!this.geometry.has(`${name}:2`)) { this.shape(name, 2); return false; }
    return true;
  }

  update(dt: number, view: CarouselView): void {
    this.clock += dt;
    const lit = view.open || this.run !== null, goal = this.run ?? view.open ? WHEEL_SPEED : 0;
    this.speed += Math.max(-SPIN_UP * dt, Math.min(SPIN_UP * dt, goal - this.speed));
    this.turn = (this.turn + this.speed * dt) % (Math.PI * 2);
    const { uBulbs, uGlow, uTime, uMirror } = this.shader.uniforms;
    uTime.value = this.clock % 1000;
    uBulbs.value = lit ? 1 : 0;
    uGlow.value = lit ? THREE.MathUtils.smoothstep(view.night, 0.1, 0.7) : 0;
    uMirror.value = view.ultra ? 1 : 0;
    this.at.subVectors(view.camera, this.object.position);
    const fine = view.ultra && Math.hypot(this.at.x, this.at.z) < BODY_NEAR && this.prepare();
    this.batch.setGeometry(this.stand, this.shape('stand', fine ? 2 : 1));
    this.batch.setGeometry(this.rotor, this.shape('rotor', fine ? 2 : 1));
    this.far = this.at.length() > GONDOLA_FAR * (this.far ? 0.9 : 1);
    for (let i = 0; i < this.cars.length; i++) {
      this.batch.setGeometry(this.cars[i], this.shape(CARS[i % CARS.length], this.far ? 0 : fine && this.hang(i, this.hook).distanceTo(this.at) < GONDOLA_NEAR ? 2 : 1));
    }
    if (this.speed) this.pose();
  }

  /** závěs gondoly v soustavě atrakce; kolo se točí kolem osy z */
  private hang(i: number, out: THREE.Vector3): THREE.Vector3 {
    const a = (i / WHEEL.gondolas) * Math.PI * 2 - this.turn;
    return out.set(Math.sin(a) * WHEEL.r, WHEEL.hubY + Math.cos(a) * WHEEL.r, 0);
  }

  private pose(): void {
    this.batch.setMatrix(this.rotor, this.m.makeRotationZ(this.turn).setPosition(0, WHEEL.hubY, 0));
    for (let i = 0; i < this.cars.length; i++) this.batch.setMatrix(this.cars[i], this.m.makeTranslation(this.hang(i, this.hook)));
  }

  /** oči sedícího v gondole; sedí na severní straně lavice kousek vedle tyče, před sebou má město */
  eye(i: number, out: THREE.Vector3): THREE.Vector3 {
    const { x, y } = this.hang(i, this.hook);
    return out.set(x + 0.32, y + GONDOLA.seat + 0.72, -0.52).add(this.object.position);
  }

  /** sedák na lavici gondoly `i` ve směru `a` od dvířek; vrací natočení čelem do středu */
  seat(i: number, a: number, out: THREE.Vector3): number {
    const { x, y } = this.hang(i, this.hook), dx = Math.cos(a) * 0.68, dz = -Math.sin(a) * 0.68;
    out.set(x + dx, y + GONDOLA.seat, dz).add(this.object.position);
    return Math.atan2(-dx, -dz);
  }

  /** gondola nejblíž nástupišti */
  lowest(): number {
    let best = 0, low = Infinity;
    for (let i = 0; i < this.cars.length; i++) { const { y } = this.hang(i, this.hook); if (y < low) { low = y; best = i; } }
    return best;
  }
}
