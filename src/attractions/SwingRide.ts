// Řetízkový kolotoč za chodu: jedna dávka (pódium se sloupem, koruna a sedačky), rozjezd a brzdění, sedačky se odklánějí
// podle odstředivé síly a jemně houpají. Tvar je ve swingModel.ts.
import * as THREE from 'three';
import { ColorBatch } from '../world/colorBatch';
import type { CarouselView } from './Carousel';
import { fairMaterial } from './fairMaterial';
import { SWING, swingAngle, swingBase, swingCrown, swingSeat, type SwingDetail } from './swingModel';

/** plná rychlost (rad/s): osm otáček za minutu */
export const SWING_SPEED = 0.85;
const SPIN_UP = 0.13;
/** veřejná jízda a zastávka na výměnu lidí (s) */
const RUN = 90, STOP = 20;
const SEAT_NEAR = 12, BODY_NEAR = 45;

export class SwingRide {
  readonly object = new THREE.Group();
  turn = 0;
  speed = 0;
  /** řídí jízda hráče: true jede, false brzdí, null veřejný provoz */
  run: boolean | null = null;
  private readonly batch: ColorBatch;
  private readonly shader = fairMaterial({
    key: 'swing', snowY: SWING.crownY,
    // věnec na obrubě koruny, ramena se žárovkami a sloup; střecha zvenku jen u okraje
    lamp: `vec2 d = p.xz / max(length(p.xz), 0.01);
  float k = 1.3 * fairLamp(p, n, d.x * ${(SWING.rimR + 0.1).toFixed(2)}, ${SWING.rimY.toFixed(2)}, d.y * ${(SWING.rimR + 0.1).toFixed(2)})
    + 1.1 * fairLamp(p, n, d.x * 4.0, ${(SWING.hangY - 0.1).toFixed(2)}, d.y * 4.0) + 0.6 * fairLamp(p, n, d.x * 1.25, clamp(p.y, 1.7, 6.1), d.y * 1.25);
  return k * mix(1.0, 0.12, smoothstep(${SWING.crownY.toFixed(2)}, ${(SWING.crownY + 0.25).toFixed(2)}, p.y));`,
  });
  private readonly geometry = new Map<string, number>();
  private readonly base: number;
  private readonly crown: number;
  private readonly seats: number[];
  private readonly m = new THREE.Matrix4();
  private readonly tilt = new THREE.Matrix4();
  private readonly at = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  /** stojící kolotoč se nepřepočítává */
  private still = false;
  private detailed = false;
  private clock = 0;
  private angle = 0;

  constructor(x: number, y: number, z: number, private readonly gateAt = 0) {
    this.object.name = 'fair-swing';
    this.object.position.set(x, y, z);
    this.batch = new ColorBatch(this.shader.material, { name: 'fair-swing-batch', instances: 24, vertices: 16384, indices: 24576 });
    this.object.add(this.batch.mesh);
    this.base = this.batch.addInstance(this.shape('base', 1), this.m.identity());
    this.crown = this.batch.addInstance(this.shape('crown', 1), this.m);
    this.seats = Array.from({ length: SWING.seats }, () => this.batch.addInstance(this.shape('seat', 1), this.m));
    this.pose();
  }

  private shape(name: 'base' | 'crown' | 'seat', detail: SwingDetail): number {
    const key = `${name}:${detail}`;
    let id = this.geometry.get(key);
    if (id === undefined) {
      const geo = name === 'base' ? swingBase(detail, this.gateAt) : name === 'crown' ? swingCrown(detail) : swingSeat(detail);
      id = this.batch.addGeometry(geo);
      geo.dispose();
      this.geometry.set(key, id);
    }
    return id;
  }

  private prepare(): boolean {
    for (const name of ['base', 'crown', 'seat'] as const) if (!this.geometry.has(`${name}:2`)) { this.shape(name, 2); return false; }
    return true;
  }

  update(dt: number, view: CarouselView): void {
    this.clock += dt;
    const going = this.run ?? (view.open && this.clock % (RUN + STOP) < RUN), goal = going ? SWING_SPEED : 0;
    this.speed += Math.max(-SPIN_UP * dt, Math.min(SPIN_UP * dt, goal - this.speed));
    this.turn = (this.turn + this.speed * dt) % (Math.PI * 2);
    this.angle = swingAngle(this.speed);
    const { uBulbs, uGlow, uTime, uMirror } = this.shader.uniforms, lit = view.open || this.run !== null;
    uTime.value = this.clock % 1000;
    uBulbs.value = lit ? 1 : 0;
    uGlow.value = lit ? THREE.MathUtils.smoothstep(view.night, 0.1, 0.7) : 0;
    uMirror.value = view.ultra ? 1 : 0;
    const eye = this.eye.subVectors(view.camera, this.object.position), far = eye.length();
    // zdálky otáčení není vidět
    if (far > 260) {
      // kdo se v Ultra přemístil rovnou od kolotoče, nenechá za sebou podrobnou podobu
      this.detail(false);
      this.still = false;
      return;
    }
    const fine = view.ultra && far < BODY_NEAR && this.prepare();
    this.detail(fine);
    if (this.speed || !this.still) this.pose();
    this.still = !this.speed;
    for (let i = 0; i < this.seats.length; i++) {
      this.seat(i, this.at);
      this.batch.setGeometry(this.seats[i], this.shape('seat', fine && this.at.sub(this.object.position).distanceTo(eye) < SEAT_NEAR ? 2 : 1));
    }
  }

  /** přepne podobu podstavce a koruny; hrubá vrátí i sedačky */
  private detail(fine: boolean): void {
    if (fine === this.detailed) return;
    this.detailed = fine;
    this.batch.setGeometry(this.base, this.shape('base', fine ? 2 : 1));
    this.batch.setGeometry(this.crown, this.shape('crown', fine ? 2 : 1));
    if (!fine) for (const id of this.seats) this.batch.setGeometry(id, this.shape('seat', 1));
  }

  /** odklon sedačky `i` od svislice ke středu (rad) s jemným houpáním */
  lean(i: number): number { return this.angle + 0.03 * (this.speed / SWING_SPEED) * Math.sin(this.clock * 1.7 + i * 2.4); }

  private pose(): void {
    this.batch.setMatrix(this.crown, this.m.makeRotationY(this.turn));
    this.seats.forEach((id, i) => {
      const a = (i / SWING.seats) * Math.PI * 2 + this.turn;
      this.m.makeRotationY(a + Math.PI).multiply(this.tilt.makeRotationZ(-this.lean(i)));
      this.batch.setMatrix(id, this.m.setPosition(Math.cos(a) * SWING.hangR, SWING.hangY, -Math.sin(a) * SWING.hangR));
    });
  }

  /** horní plocha sedáku ve světě a směr jízdy */
  seat(i: number, out: THREE.Vector3): number {
    const a = (i / SWING.seats) * Math.PI * 2 + this.turn, l = this.lean(i), r = SWING.hangR + Math.sin(l) * SWING.chain;
    out.set(Math.cos(a) * r, SWING.hangY - Math.cos(l) * SWING.chain, -Math.sin(a) * r).add(this.object.position);
    return a + Math.PI;
  }

  /** sedačka nejblíž místu `x`, `z` */
  nearest(x: number, z: number): number {
    const p = new THREE.Vector3();
    let best = 0, dist = Infinity;
    for (let i = 0; i < SWING.seats; i++) { this.seat(i, p); const d = Math.hypot(p.x - x, p.z - z); if (d < dist) { dist = d; best = i; } }
    return best;
  }
}
