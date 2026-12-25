// Kolotoč s koníky za chodu: jedna dávka (tělo, schod, kočárky a koně jako instance), koně na klikách se střídavě
// zvedají, rozjezd a brzdění, podrobnost podle vzdálenosti a úrovně Ultra. Tvar je v carouselModel.ts a carouselHorse.ts.
import * as THREE from 'three';
import { ColorBatch } from '../world/colorBatch';
import { COATS, horseGeometry, type HorseDetail } from './carouselHorse';
import { fairMaterial } from './fairMaterial';
import { carouselBody, carouselStep, CAROUSEL, chariotGeometry, CHARIOT_SEAT, CHARIOTS, mounts, placeAt, saddleHeight, type Mount } from './carouselModel';

/** plná rychlost (rad/s): asi pět otáček za minutu, krajní kůň jede 2,9 m/s */
export const CAROUSEL_SPEED = 0.5;
const SPIN_UP = 0.13;
/** veřejná jízda a zastávka na výměnu lidí (s) */
const RUN = 100, STOP = 18;
/** odkud je vidět podrobný kůň, prostřední kůň a podrobné tělo (m) */
const HORSE_NEAR = 9, HORSE_MID = 24, BODY_NEAR = 45;

export interface CarouselView { camera: THREE.Vector3; open: boolean; night: number; ultra: boolean }

export class Carousel {
  readonly object = new THREE.Group();
  readonly mounts: Mount[] = mounts();
  /** natočení a úhlová rychlost (rad, rad/s) */
  turn = 0;
  speed = 0;
  /** řídí jízda hráče: true jede, false brzdí, null veřejný provoz */
  run: boolean | null = null;
  private readonly batch: ColorBatch;
  private readonly shader = fairMaterial({
    key: 'carousel', snowY: CAROUSEL.crownY,
    // nejbližší místo žárovkového věnce na obrubě, girlandy na stropě a střed; plachta střechy svítí zvenku jen u okraje
    lamp: `vec2 d = p.xz / max(length(p.xz), 0.01);
  float k = fairLamp(p, n, d.x * ${(CAROUSEL.rimR + 0.1).toFixed(2)}, ${CAROUSEL.rimY.toFixed(2)}, d.y * ${(CAROUSEL.rimR + 0.1).toFixed(2)})
    + 0.8 * fairLamp(p, n, d.x * 4.4, ${(CAROUSEL.ceilY - 0.3).toFixed(2)}, d.y * 4.4) + 0.35 * fairLamp(p, n, d.x * 1.8, 2.4, d.y * 1.8);
  return k * mix(1.0, 0.12, smoothstep(${CAROUSEL.crownY.toFixed(2)}, ${(CAROUSEL.crownY + 0.25).toFixed(2)}, p.y));`,
  });
  private readonly geometry = new Map<string, number>();
  private readonly body: number;
  private readonly step: number;
  private readonly horses: number[];
  private readonly chariots: number[];
  private readonly m = new THREE.Matrix4();
  private readonly at = new THREE.Vector3();
  private clock = 0;
  private drawn = NaN;

  constructor(x: number, y: number, z: number) {
    this.object.name = 'fair-carousel';
    this.object.position.set(x, y, z);
    this.batch = new ColorBatch(this.shader.material, { name: 'fair-carousel-batch', instances: 24, vertices: 32768, indices: 65536 });
    this.object.add(this.batch.mesh);
    this.step = this.batch.addInstance(this.shape('step', 1), this.m.identity());
    this.body = this.batch.addInstance(this.shape('body', 1), this.m);
    this.horses = this.mounts.map((mount) => this.batch.addInstance(this.shape(`horse${mount.coat}`, 0), this.m));
    this.chariots = CHARIOTS.map(() => this.batch.addInstance(this.shape('chariot', 1), this.m));
    for (let i = 0; i < COATS.length; i++) this.shape(`horse${i}`, 1);
    this.pose();
  }

  private shape(name: string, detail: HorseDetail): number {
    const key = `${name}:${detail}`;
    let id = this.geometry.get(key);
    if (id === undefined) {
      const fine = detail === 2 ? 2 : 1;
      const geo = name === 'body' ? carouselBody(fine) : name === 'step' ? carouselStep(fine) : name === 'chariot' ? chariotGeometry(fine) : horseGeometry(COATS[+name.slice(5)], detail);
      id = this.batch.addGeometry(geo);
      geo.dispose();
      this.geometry.set(key, id);
    }
    return id;
  }

  /** připraví jeden podrobný díl za snímek, aby přiblížení v Ultra neškublo; true = všechno je hotové */
  private prepare(): boolean {
    for (const name of ['body', 'horse0', 'horse1', 'horse2', 'horse3', 'chariot', 'step']) if (!this.geometry.has(`${name}:2`)) { this.shape(name, 2); return false; }
    return true;
  }

  update(dt: number, view: CarouselView): void {
    this.clock += dt;
    const going = this.run ?? (view.open && this.clock % (RUN + STOP) < RUN);
    const goal = going ? CAROUSEL_SPEED : 0;
    this.speed += Math.max(-SPIN_UP * dt, Math.min(SPIN_UP * dt, goal - this.speed));
    this.turn = (this.turn + this.speed * dt) % (Math.PI * 2);
    const { uBulbs, uGlow, uTime, uMirror } = this.shader.uniforms, lit = view.open || this.run !== null;
    uTime.value = this.clock % 1000;
    uBulbs.value = lit ? 1 : 0;
    uGlow.value = lit ? THREE.MathUtils.smoothstep(view.night, 0.1, 0.7) : 0;
    uMirror.value = view.ultra ? 1 : 0;

    const far = this.at.subVectors(view.camera, this.object.position).length();
    // zdálky otáčení není vidět
    if (far > 260) return;
    const fine = view.ultra && far < BODY_NEAR && this.prepare();
    this.batch.setGeometry(this.body, this.shape('body', fine ? 2 : 1));
    this.batch.setGeometry(this.step, this.shape('step', fine ? 2 : 1));
    for (const id of this.chariots) this.batch.setGeometry(id, this.shape('chariot', fine && far < 20 ? 2 : 1));
    this.mounts.forEach((mount, i) => {
      const a = mount.a + this.turn, d = Math.hypot(Math.cos(a) * mount.r - this.at.x, 1.7 - this.at.y, -Math.sin(a) * mount.r - this.at.z);
      this.batch.setGeometry(this.horses[i], this.shape(`horse${mount.coat}`, d > HORSE_MID ? 0 : fine && d < HORSE_NEAR ? 2 : 1));
    });
    this.pose();
  }

  private pose(): void {
    if (this.drawn === this.turn) return;
    this.drawn = this.turn;
    this.batch.setMatrix(this.body, this.m.makeRotationY(this.turn));
    this.mounts.forEach((mount, i) => this.batch.setMatrix(this.horses[i], placeAt(mount.r, mount.a + this.turn, saddleHeight(mount, this.turn), this.m)));
    CHARIOTS.forEach((c, i) => this.batch.setMatrix(this.chariots[i], placeAt(c.r, c.a + this.turn, CAROUSEL.floorY, this.m)));
  }

  /** vrchol sedla ve světě a směr koně */
  saddle(index: number, out: THREE.Vector3): number {
    const mount = this.mounts[index], a = mount.a + this.turn;
    out.set(Math.cos(a) * mount.r, saddleHeight(mount, this.turn), -Math.sin(a) * mount.r).add(this.object.position);
    return a + Math.PI;
  }

  /** sedák kočárku `i`, `side` ±1 = strana; vrací natočení */
  bench(i: number, side: number, out: THREE.Vector3): number {
    const c = CHARIOTS[i], a = c.a + this.turn;
    out.set(side * 0.29, CHARIOT_SEAT, -0.42).applyMatrix4(placeAt(c.r, a, CAROUSEL.floorY, this.m)).add(this.object.position);
    return a + Math.PI;
  }

  /** nejbližší kůň vnější řady, na kterého se nastupuje z místa `x`, `z`; přednost má volný */
  nearest(x: number, z: number, taken?: ReadonlySet<number>): number {
    const outer = Math.max(...this.mounts.map((m) => m.r)), p = new THREE.Vector3();
    let best = 0, dist = Infinity;
    this.mounts.forEach((m, i) => {
      if (m.r < outer) return;
      this.saddle(i, p);
      const d = Math.hypot(p.x - x, p.z - z) + (taken?.has(i) ? 100 : 0);
      if (d < dist) { dist = d; best = i; }
    });
    return best;
  }
}
