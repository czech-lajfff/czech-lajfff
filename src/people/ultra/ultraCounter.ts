// Prodavač za pultem v podobě Ultra: opře se dlaněmi o pult, a když před stánkem někdo stojí, vezme z pultu zboží,
// podá ho přes pult, položí a za chvíli uklidí. Jednodušší postavy se to netýká. Ruce míří na skutečnou výšku a okraj
// pultu, úhly paží se proto počítají až po pohybu trupu (ultraMotion.ts).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { smoothstep } from '../../core/util';
import { BONE, type PoseOut } from '../../player/avatarPose';
import { applyLampLight } from '../../world/lampLight';
import { aimHand, curlHand, reachArm } from './ultraReach';

export type CounterItem = 'mug' | 'bag' | 'box' | 'tray' | 'fruit' | 'bouquet' | 'toy';
/** pult před postavou v metrech vůči ní: x doleva, z dopředu, výšky od chodidel */
export interface CounterSpot {
  /** horní plocha a bližší okraj pultu */
  top: number; edge: number;
  item: CounterItem;
  /** kde zboží stojí a kam ho prodavač položí zákazníkovi */
  home: readonly [number, number]; place: readonly [number, number];
  /** výška zboží nad pultem při podávání (přes to, co na pultu leží) */
  lift: number;
  /** před pultem někdo stojí */
  serve: boolean;
}

/** jedna obsluha i s opřením o pult (s) */
export const COUNTER_CYCLE = 19;
export interface CounterBeat {
  /** pravá ruka: 0 dlaň na pultu … 1 úchop zboží */
  grip: number;
  /** zboží je v ruce */
  held: boolean;
  /** poloha zboží: 0 doma … 1 u zákazníka, zdvih 0–1 a natažení přes pult 0–1 */
  way: number; raise: number; offer: number;
  /** opření o pult 0–1 */
  lean: number;
  /** zboží právě stojí u zákazníka */
  placed: boolean;
}
const ramp = (a: number, b: number, t: number): number => smoothstep(a, b, t);

/** průběh jedné obsluhy v čase `t` (s); bez zákazníka jen opření a narovnání */
export function counterBeat(t: number, serve: boolean): CounterBeat {
  const up = ramp(7.6, 8.8, t) * (1 - ramp(11.6, 12.8, t));
  if (!serve) return { grip: 0, held: false, way: 0, raise: 0, offer: 0, lean: 1 - 0.75 * up, placed: false };
  // vzít 3,0–4,2, podat do 5,6, chvíli držet, položit do 8,2; sklidit 13,0–16,0
  const give = ramp(2.4, 3.6, t) * (1 - ramp(8.5, 9.5, t)), take = ramp(12, 13.2, t) * (1 - ramp(15.9, 16.9, t));
  const back = ramp(13.6, 15.5, t);
  const offer = ramp(4.3, 5.6, t) * (1 - ramp(7.2, 8.2, t));
  return {
    grip: Math.max(give, take), held: (t > 3.9 && t < 8.35) || (t > 13.4 && t < 15.7),
    way: ramp(4.3, 7.8, t) * (1 - ramp(13.7, 15.4, t)), offer,
    raise: Math.max(offer, 1.4 * back * (1 - back)),
    lean: 1 - 0.35 * ramp(2.4, 3.6, t) * (1 - ramp(9, 10.5, t)) - 0.35 * take, placed: t > 8.35 && t <= 13.4,
  };
}

const ITEM: Record<CounterItem, { radius: number; height: number }> = { mug: { radius: 0.041, height: 0.095 }, bag: { radius: 0.045, height: 0.17 }, box: { radius: 0.044, height: 0.085 }, tray: { radius: 0.05, height: 0.07 }, fruit: { radius: 0.045, height: 0.16 }, bouquet: { radius: 0.026, height: 0.3 }, toy: { radius: 0.036, height: 0.085 } };

/** zboží se středem dna v počátku */
function itemGeometry(kind: CounterItem): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], c = new THREE.Color();
  const add = (g: THREE.BufferGeometry, color: string, x = 0, y = 0, z = 0) => {
    const n = g.getAttribute('position').count, a = new Float32Array(n * 3);
    c.set(color);
    for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    parts.push(g.translate(x, y, z));
  };
  const lathe = (p: [number, number][], n = 20) => new THREE.LatheGeometry(p.map(([x, y]) => new THREE.Vector2(x, y)), n);
  if (kind === 'mug') {
    add(lathe([[0, 0], [0.036, 0], [0.04, 0.01], [0.04, 0.092], [0.0385, 0.095], [0.036, 0.092], [0.035, 0.08]]), '#7c1b1f');
    add(lathe([[0.0355, 0], [0, 0.0005]]), '#3a0a12', 0, 0.08);
    add(new THREE.TorusGeometry(0.026, 0.006, 6, 12, Math.PI).rotateZ(-Math.PI / 2).rotateY(-Math.PI / 2), '#7c1b1f', 0, 0.048, 0.038);
  } else if (kind === 'bag') {
    add(new THREE.BoxGeometry(0.085, 0.13, 0.06), '#b58d5c', 0, 0.065);
    for (let i = 0; i < 5; i++) add(new THREE.TorusGeometry(0.026, 0.012, 6, 14).rotateX(Math.PI / 2), i % 2 ? '#a5642c' : '#b9793a', 0, 0.112 + i * 0.016);
  } else if (kind === 'box') {
    add(new THREE.BoxGeometry(0.085, 0.055, 0.085), '#e2d3b0', 0, 0.0275);
    add(new THREE.SphereGeometry(0.034, 18, 12), '#9c1119', 0, 0.052);
  } else if (kind === 'fruit') {
    // papírový sáček a nad okrajem jablka
    add(new THREE.BoxGeometry(0.085, 0.11, 0.07), '#b58d5c', 0, 0.055);
    for (const [x, y, z, color] of [[-0.02, 0.118, 0.014, '#a3231c'], [0.022, 0.116, 0.012, '#c9a23a'], [0.002, 0.12, -0.016, '#8b1f1a']] as const) {
      add(new THREE.SphereGeometry(0.023, 14, 10).scale(1, 0.92, 1), color, x, y, z);
      add(new THREE.CylinderGeometry(0.0015, 0.002, 0.014, 5), '#4a3020', x, y + 0.025, z);
    }
  } else if (kind === 'bouquet') {
    // kornout z papíru převázaný stuhou, nad ním listy a květy ve dvou kruzích
    add(lathe([[0, 0], [0.026, 0], [0.024, 0.07], [0.036, 0.12], [0.062, 0.2], [0.058, 0.198], [0, 0.17]]), '#d9cdb2');
    add(new THREE.TorusGeometry(0.025, 0.004, 6, 18).rotateX(Math.PI / 2), '#8c2f45', 0, 0.075);
    const petals = ['#c8405e', '#e6c14a', '#e9e2dc', '#b3587f'];
    for (let i = 0; i < 11; i++) {
      const inner = i < 3, a = inner ? i * 2.094 : i * 0.785 + 0.3, r = inner ? 0.019 : 0.047, x = r * Math.cos(a), z = r * Math.sin(a), y = inner ? 0.258 : 0.226 + 0.012 * (i % 2);
      add(new THREE.CylinderGeometry(0.002, 0.002, 0.07, 5), '#3f6a34', x * 0.85, y - 0.035, z * 0.85);
      add(new THREE.SphereGeometry(0.0185, 10, 6).scale(1, 0.62, 1), petals[i % 4], x, y, z);
      add(new THREE.SphereGeometry(0.007, 6, 4), i % 4 === 1 ? '#6b4a1e' : '#d9b23c', x, y + 0.008, z);
    }
    for (let i = 0; i < 7; i++) add(new THREE.SphereGeometry(0.024, 8, 6).scale(0.45, 1.25, 0.16).rotateX(0.5).rotateY(i * 0.898), '#4d7a3c', 0.052 * Math.sin(i * 0.898), 0.212, 0.052 * Math.cos(i * 0.898));
  } else if (kind === 'toy') {
    // autíčko z bukového dřeva s barevnými koly, předkem k zákazníkovi
    add(new THREE.BoxGeometry(0.052, 0.026, 0.125), '#c99a5f', 0, 0.031);
    add(new THREE.BoxGeometry(0.046, 0.03, 0.062), '#b5834a', 0, 0.059, -0.012);
    add(new THREE.BoxGeometry(0.048, 0.008, 0.068), '#a33327', 0, 0.078, -0.012);
    for (const x of [-0.031, 0.031]) for (const z of [-0.038, 0.038]) {
      add(new THREE.CylinderGeometry(0.018, 0.018, 0.012, 18).rotateZ(Math.PI / 2), '#2f5f7a', x, 0.018, z);
      add(new THREE.CylinderGeometry(0.006, 0.006, 0.015, 10).rotateZ(Math.PI / 2), '#d8b583', x, 0.018, z);
    }
  } else {
    add(new THREE.BoxGeometry(0.095, 0.022, 0.15), '#e9e2d4', 0, 0.011);
    add(new THREE.CapsuleGeometry(0.017, 0.12, 6, 12).rotateX(Math.PI / 2), '#7a2f17', 0.016, 0.037);
    add(new THREE.BoxGeometry(0.03, 0.035, 0.08), '#a06a30', -0.025, 0.036);
  }
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return g;
}

const W = new THREE.Vector3(), E = new THREE.Vector3(), f = new THREE.Vector3(), n = new THREE.Vector3(), flat = new THREE.Vector3(), good = new THREE.Vector3();
const qHand = new THREE.Quaternion(), qGrip = new THREE.Quaternion();

export class CounterWork {
  readonly item: THREE.Mesh;
  /** podíl pózy u pultu (mimo klidný stoj 0) */
  private weight = 0;
  private serving = false;
  private beat: CounterBeat = counterBeat(0, false);
  private readonly size: { radius: number; height: number };

  constructor(readonly spot: CounterSpot, private t: number) {
    this.t %= COUNTER_CYCLE;
    this.size = ITEM[spot.item];
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: spot.item === 'mug' || spot.item === 'box' ? 0.28 : 0.75 });
    applyLampLight(m, 'object');
    this.item = new THREE.Mesh(itemGeometry(spot.item), m);
    this.item.name = 'ultra-counter-item';
    this.item.castShadow = this.item.receiveShadow = true;
  }

  /** před pohybem trupu: náklon k pultu; `still` = postava klidně stojí */
  lean(dt: number, still: boolean, out: PoseOut): void {
    this.t += dt;
    if (this.t >= COUNTER_CYCLE) this.t -= COUNTER_CYCLE;
    // obsluha se nezačne ani nepřeruší uprostřed pohybu
    if (this.t < 2.2) this.serving = this.spot.serve;
    this.weight = Math.min(1, Math.max(0, this.weight + (still ? dt : -dt) / 0.6));
    const b = this.beat = counterBeat(this.t, this.serving), w = this.weight, r = out.rot;
    const bend = (0.1 + 0.07 * b.lean + 0.17 * b.offer + 0.06 * b.grip) * w;
    r[BONE.SPINE * 3] += bend * 0.6; r[BONE.CHEST * 3] += bend * 0.4;
    r[BONE.CHEST * 3 + 1] += 0.16 * b.offer * w;
    // při braní zboží se podívá na pult, jinak na lidi před sebou
    r[BONE.HEAD * 3] += (-bend + 0.3 * b.grip * (1 - b.offer)) * w;
  }

  /** po pohybu trupu: ruce na pult nebo na zboží; `k` = měřítko postavy */
  reach(bones: readonly THREE.Bone[], k: number): void {
    const { spot, beat: b, size } = this, w = this.weight;
    // zboží na pultu nebo v ruce (souřadnice postavy v jejím měřítku)
    good.set(THREE.MathUtils.lerp(spot.home[0], spot.place[0], b.way), spot.top + spot.lift * b.raise, THREE.MathUtils.lerp(spot.home[1], spot.place[1], b.way)).divideScalar(k);
    good.z += 0.05 * b.offer;
    if (w > 0) for (let i = 0; i < 2; i++) {
      const s = i ? -1 : 1, grip = i ? b.grip : 0;
      flat.set(s * 0.215, spot.top + 0.026, spot.edge + 0.055).divideScalar(k);
      aimHand(qHand, bones, i, f.set(-s * 0.2, 0.06, 1), n.set(0, -1, 0.06));
      W.copy(flat);
      if (grip > 0) {
        f.set(-s * 0.3, -0.05, 1).normalize(); n.set(-s, 0, -0.3).normalize();
        aimHand(qGrip, bones, i, f, n);
        qHand.slerp(qGrip, grip);
        E.copy(good).addScaledVector(f, -0.088).addScaledVector(n, -(size.radius / k + 0.02));
        E.y += Math.min(size.height * 0.55, 0.06) / k;
        W.lerp(E, grip);
        W.y += 0.05 * Math.sin(Math.PI * grip);
      }
      reachArm(bones, i, W, qHand, w);
    }
    this.item.position.copy(good); this.item.scale.setScalar(1 / k);
    if (w <= 0) return;
    curlHand(bones, 0, 0, w); curlHand(bones, 1, b.grip, w);
  }

  dispose(): void {
    this.item.removeFromParent();
    this.item.geometry.dispose();
    (this.item.material as THREE.Material).dispose();
  }
}
