// Vrtule letadla v Ultra: zkroucené listy a kužel, při otáčkách průsvitný kotouč místo listů.
import * as THREE from 'three';
import { applyLampLight } from '../../world/lampLight';

export const PROP_AT = [0, 1.22, 3.63] as const, PROP_RADIUS = 1.0;

/** list podél +y: hloubka, tloušťka a zkroucení se mění od kořene ke špičce */
function blade(): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [], n = 20, around = 12;
  for (let i = 0; i <= n; i++) {
    const t = i / n, r = 0.09 + (PROP_RADIUS - 0.09) * t, tip = Math.sqrt(Math.max(0.0004, 1 - Math.max(0, (t - 0.86) / 0.14) ** 2));
    const chord = (0.075 + 0.075 * Math.sin(Math.min(1, t * 1.5) * Math.PI / 2) - 0.045 * t) * tip, thick = (0.034 - 0.027 * Math.min(1, t * 1.3)) * tip, a = 1.05 - 0.78 * t;
    for (let k = 0; k < around; k++) { const u = k / around * Math.PI * 2, x = Math.cos(u) * chord / 2, z = Math.sin(u) * thick / 2; pos.push(x * Math.cos(a) - z * Math.sin(a), r, x * Math.sin(a) + z * Math.cos(a)); }
  }
  for (let i = 0; i < n; i++) for (let k = 0; k < around; k++) { const a = i * around + k, b = i * around + (k + 1) % around, c = a + around, d = b + around; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  g.setAttribute('color', new THREE.Float32BufferAttribute(pos.flatMap((_, i) => (i % 3 ? [] : pos[i + 1] > TIP_R ? TIP : DARK)), 3));
  return g;
}

const DARK = [0.012, 0.013, 0.014], TIP = [0.72, 0.68, 0.55], TIP_R = 0.88 * PROP_RADIUS;

/** průměrná síla stop dvou listů po celém kruhu: o ni kotouč ztmavne, když stopy při otáčkách zmizí */
const STREAK = 0.3, STREAK_MEAN = STREAK * 63 / 256;

/** Rovnoměrný průhledný kotouč, světlé konce listů splývají v prstenec; `streak` = jen měkké stopy dvou listů. */
function blurDisc(streak: boolean): THREE.BufferGeometry {
  const g = new THREE.RingGeometry(0.12, PROP_RADIUS, 72, 16), p = g.getAttribute('position'), c = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), r = Math.hypot(x, y), tip = r > TIP_R;
    c.set(tip ? TIP : DARK, i * 4);
    c[i * 4 + 3] = (streak ? STREAK * (y / r) ** 10 : 0.13) * (tip ? 1 : 1.25 - 0.6 * r) * (1 - THREE.MathUtils.smoothstep(r, 0.96, 1) * 0.8);
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 4));
  return g;
}

/** Jak silně jsou při otáčkách 0–1 vidět stopy listů: při volnoběhu a rozbíhání naplno, za letu vůbec (blikaly by). */
export const streakAt = (speed: number): number => 1 - THREE.MathUtils.smoothstep(speed, 0.4, 0.6);

/** `spin(tah, dt)` točí vrtulí a od středních otáček vymění listy za kotouč */
export class Propeller {
  readonly root = new THREE.Group();
  private readonly blades: THREE.Mesh;
  private readonly disc: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly streaks: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private speed = 0;

  constructor() {
    const dark = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.25 }), red = new THREE.MeshStandardMaterial({ color: '#8e1518', roughness: 0.3, metalness: 0.1 });
    applyLampLight(dark, 'object'); applyLampLight(red, 'object');
    const a = blade(); this.blades = new THREE.Mesh(a, dark);
    const second = new THREE.Mesh(a, dark); second.rotation.z = Math.PI; this.blades.add(second);
    const spinner = new THREE.Mesh(new THREE.LatheGeometry([[0.17, -0.02], [0.17, 0.05], [0.15, 0.14], [0.105, 0.23], [0.05, 0.29], [0, 0.31]].map(([x, y]) => new THREE.Vector2(x, y)), 32).rotateX(Math.PI / 2), red);
    const haze = (streak: boolean) => {
      const m = new THREE.Mesh(blurDisc(streak), new THREE.MeshStandardMaterial({ roughness: 0.7, transparent: true, vertexColors: true, side: THREE.DoubleSide, depthWrite: false, forceSinglePass: true }));
      applyLampLight(m.material, 'object'); m.position.z = 0.04; m.visible = false;
      return m;
    };
    this.disc = haze(false); this.streaks = haze(true);
    this.blades.position.z = 0.04;
    for (const m of [this.blades, second, spinner]) m.castShadow = true;
    this.root.position.set(...PROP_AT); this.root.name = 'plane:propeller'; this.root.add(this.blades, spinner, this.disc, this.streaks);
  }

  /** `running` = motor běží, i na volnoběh se točí */
  spin(throttle: number, running: boolean, dt: number): void {
    const want = running ? 0.28 + 0.72 * throttle : 0;
    this.speed += (want - this.speed) * (1 - Math.exp(-dt * (running ? 1.6 : 0.7)));
    this.root.rotation.z += Math.min(this.speed * 60, 21) * dt;
    const blur = this.speed > 0.24;
    const streak = streakAt(this.speed);
    this.disc.visible = blur; this.blades.visible = !blur;
    this.streaks.visible = blur && streak > 0;
    this.streaks.material.opacity = streak;
    this.disc.material.opacity = 1 + STREAK_MEAN / 0.13 * (1 - streak);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
  }
}
