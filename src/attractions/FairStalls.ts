// Stánky pouti v jedné dávce: čtyři druhy, podrobnost podle vzdálenosti a úrovně Ultra, večer svítí žárovky pod markýzou.
// Tvary jsou ve fairStall.ts, místa ve fairLogic.ts.
import * as THREE from 'three';
import { ColorBatch } from '../world/colorBatch';
import type { CarouselView } from './Carousel';
import { fairMaterial } from './fairMaterial';
import { STALL_KINDS, STALL_LAMPS, stallGeometry, type StallDetail, type StallKind } from './fairStall';

export interface StallPlace { x: number; y: number; z: number; heading: number }
const FINE = 11, MID = 42;
const [LAMP_STEP, LAMP_Y, LAMP_Z] = [STALL_LAMPS.width / (STALL_LAMPS.count - 1), STALL_LAMPS.y, STALL_LAMPS.z].map((v) => v.toFixed(4));

export class FairStalls {
  readonly object = new THREE.Group();
  private readonly batch: ColorBatch;
  private readonly shader = fairMaterial({
    key: 'stall', local: true, grow: 0.05,
    // na markýze sníh jen shora, zboží a police pod ní zůstanou čisté
    snowY: 'mix(2.42, 2.2, step(1.12, vRide.z))',
    // girlanda pod markýzou (každá žárovka má kolem sebe vlastní světlou skvrnu) a světlo uvnitř nad pultem; střecha a záda svítí jen slabě
    lamp: `vec3 q = p - vec3(clamp(floor(p.x / ${LAMP_STEP} + 0.5), -6.0, 6.0) * ${LAMP_STEP}, ${LAMP_Y}, ${LAMP_Z});
  float k = 0.75 * fairLamp(p, n, clamp(p.x, -1.6, 1.6), 2.15, 1.9) + 1.1 * exp(-55.0 * dot(q, q)) + 0.8 * fairLamp(p, n, clamp(p.x, -1.1, 1.1), 2.3, 0.35);
  return k * mix(1.0, 0.1, max(smoothstep(2.42, 2.5, p.y) * step(p.z, 1.12), step(p.z, -1.09)));`,
  });
  private readonly geometry = new Map<string, number>();
  private readonly ids: number[];
  private clock = 0;

  constructor(readonly places: readonly StallPlace[]) {
    this.object.name = 'fair-stalls';
    this.batch = new ColorBatch(this.shader.material, { name: 'fair-stalls-batch', instances: places.length, vertices: 24576, indices: 36864 });
    this.object.add(this.batch.mesh);
    const m = new THREE.Matrix4();
    this.ids = places.map((p, i) => this.batch.addInstance(this.shape(this.kind(i), 0), m.makeRotationY(p.heading).setPosition(p.x, p.y, p.z)));
    for (const kind of STALL_KINDS) this.shape(kind, 1);
  }

  kind(i: number): StallKind { return STALL_KINDS[i % STALL_KINDS.length]; }

  private shape(kind: StallKind, detail: StallDetail): number {
    const key = `${kind}:${detail}`;
    let id = this.geometry.get(key);
    if (id === undefined) {
      const geo = stallGeometry(kind, detail);
      id = this.batch.addGeometry(geo);
      geo.dispose();
      this.geometry.set(key, id);
    }
    return id;
  }

  update(dt: number, view: CarouselView): void {
    this.clock += dt;
    const { uBulbs, uGlow, uTime, uMirror } = this.shader.uniforms;
    uTime.value = this.clock % 1000;
    uBulbs.value = view.open ? 1 : 0;
    uGlow.value = view.open ? THREE.MathUtils.smoothstep(view.night, 0.1, 0.7) : 0;
    uMirror.value = view.ultra ? 1 : 0;
    // nejvýš jeden nový podrobný druh za snímek
    let built = false;
    this.places.forEach((p, i) => {
      const d = Math.hypot(view.camera.x - p.x, view.camera.y - p.y - 1.5, view.camera.z - p.z), kind = this.kind(i);
      let detail: StallDetail = d < MID ? 1 : 0;
      if (view.ultra && d < FINE) {
        const ready = this.geometry.has(`${kind}:2`);
        if (ready || !built) { detail = 2; built ||= !ready; }
      }
      this.batch.setGeometry(this.ids[i], this.shape(kind, detail));
    });
  }
}
