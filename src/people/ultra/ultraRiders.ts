// Ruce sedících v podobě Ultra: na stehnech, složené v klíně, s telefonem, knihou, jídlem, s taškou na klíně nebo na tyči.
// Jednodušší postavy se to netýká. Ruce se počítají až po pohybu trupu (ultraMotion.ts), jinak by se od věcí odlepily.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BONE, type AvatarDims, type PoseOut } from '../../player/avatarPose';
import { nearShadowOnly } from '../../render/nearShadow';
import { applyLampLight } from '../../world/lampLight';
import { barHold, GRIP, METRO_RAIL, poleGrip, railGrip, reaches, type StandGrip } from '../../vehicles/ultra/standGrip';
import { aimHand, clearElbow, curlHand, reachArm, stretch, trunkFront, type Elbow, type Trunk } from './ultraReach';
import { ultraBone } from './ultraRig';

/** kniha a jídlo se nelosují, dostane je jen ten, komu je někdo určí (`PeopleRenderer.setHabit`) */
export type RiderHabit = 'thighs' | 'lap' | 'phone' | 'bag' | 'book' | 'snack';
/** svislá tyč ve voze (m, v soustavě cestujících) */
export interface RiderPole { x: number; z: number }

/** zvyk podle stálého čísla osoby; děti nemají kabelku */
export function riderHabit(seed: number, child = false): RiderHabit {
  const k = (Math.imul(seed ^ (seed >>> 15), 0x9e3779b1) >>> 0) % 100;
  return k < 32 ? 'thighs' : k < 54 ? 'lap' : k < 82 || child ? 'phone' : 'bag';
}

/** nejbližší tyč, na kterou stojící dosáhne, nebo madlo metra nad ním; poloha v soustavě postavy (x doleva, z dopředu) */
export const poleInReach = poleGrip;
export const metroGrip = (poles: readonly RiderPole[], x: number, z: number, heading: number): StandGrip | null => poleGrip(poles, x, z, heading) ?? railGrip(METRO_RAIL.x, METRO_RAIL.y, x, heading);

const paint = (g: THREE.BufferGeometry, color: string): THREE.BufferGeometry => {
  const c = new THREE.Color(color), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  return g.setAttribute('color', new THREE.BufferAttribute(a, 3));
};
const PHONE = { w: 0.072, h: 0.15, d: 0.009 } as const;
const BAG = { w: 0.3, h: 0.18, d: 0.12 } as const;
const BOOK = { w: 0.145, h: 0.205, d: 0.013, open: 0.13 } as const;
const BOOK_COLORS = ['#6e2f2a', '#26435c', '#3d5640', '#8a6a34', '#4b3a57'];
/** pečivo v papíru: poloměr a půlka délky */
const SNACK = { r: 0.024, half: 0.068 } as const;
const BAG_COLORS = ['#3b2a20', '#23262b', '#5a3a2a', '#4a4f3c', '#6b2f33'];

/** tloušťka předloktí i s rukávem, o kterou jeho osa míjí trup */
const FOREARM = 0.034;
/** největší natažení paže s rukama v klíně, při kterém má loket ještě kam uhnout, a o kolik dál od sebe jsou pak zápěstí */
const SLACK = 0.96, WIDER = 0.8;
type Item = 'phone' | 'bag' | 'book' | 'snack';
const ITEMS: ReadonlySet<RiderHabit> = new Set<Item>(['phone', 'bag', 'book', 'snack']);
const ROUGH: Record<Item, number> = { phone: 0.3, bag: 0.7, book: 0.85, snack: 0.8 };

/** telefon (displej na +z), otevřená kniha (stránky na +z), pečivo podél y, nebo taška se dnem v počátku; jeden mesh */
function itemMesh(habit: Item, seed: number): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  if (habit === 'phone') {
    parts.push(paint(new RoundedBoxGeometry(PHONE.w, PHONE.h, PHONE.d, 2, 0.004), '#15171a'));
    parts.push(paint(new THREE.PlaneGeometry(PHONE.w - 0.007, PHONE.h - 0.01).translate(0, 0, PHONE.d / 2 + 0.0006), '#b9c6d6'));
  } else if (habit === 'book') {
    for (const s of [1, -1]) {
      // půlka knihy: desky, blok stránek a řádky textu; u hřbetu se půlky potkají
      const half = [
        paint(new THREE.BoxGeometry(BOOK.w, BOOK.h, 0.003), BOOK_COLORS[(seed >>> 3) % BOOK_COLORS.length]),
        paint(new RoundedBoxGeometry(BOOK.w - 0.006, BOOK.h - 0.008, BOOK.d, 1, 0.003).translate(0, 0, BOOK.d / 2 + 0.001), '#e6dfce'),
      ];
      for (let i = 0; i < 15; i++) {
        const w = (BOOK.w - 0.036) * (i % 5 === 4 ? 0.55 : 1);
        half.push(paint(new THREE.PlaneGeometry(w, 0.0024).translate((w - BOOK.w + 0.036) / 2, BOOK.h * 0.39 - i * 0.0112, BOOK.d + 0.0016), '#8f8a80'));
      }
      for (const g of half) parts.push(g.translate(s * BOOK.w / 2, 0, 0).rotateY(-s * BOOK.open));
    }
  } else if (habit === 'snack') {
    const bread = paint(new THREE.CapsuleGeometry(SNACK.r, SNACK.half * 2 - SNACK.r * 2, 6, 16, 12), '#8a5a2c'), p = bread.getAttribute('position'), c = bread.getAttribute('color');
    const crust = new THREE.Color('#8a5a2c'), crumb = new THREE.Color('#c79c64'), mix = new THREE.Color();
    // šikmé zářezy v kůrce jsou světlejší
    for (let i = 0; i < p.count; i++) mix.copy(crust).lerp(crumb, THREE.MathUtils.smoothstep(Math.sin((p.getY(i) + p.getX(i) * 0.7) * 150), 0.1, 0.9)).toArray(c.array, i * 3);
    // zmačkaný papír kolem spodní půlky, nahoře rozevřený
    const paper = paint(new THREE.CylinderGeometry(SNACK.r + 0.007, SNACK.r - 0.002, SNACK.half * 1.1, 18, 4).translate(0, -SNACK.half * 0.48, 0), '#ddd6c6'), q = paper.getAttribute('position');
    for (let i = 0; i < q.count; i++) {
      const x = q.getX(i), z = q.getZ(i), up = (q.getY(i) + SNACK.half) / (SNACK.half * 1.1), a = Math.atan2(z, x), k = 1 + 0.07 * up * Math.sin(a * 5 + up * 4) + 0.04 * Math.sin(a * 9 - up * 7);
      q.setXYZ(i, x * k, q.getY(i) + 0.006 * up * Math.sin(a * 3), z * k);
    }
    paper.computeVertexNormals();
    parts.push(bread, paper);
  } else {
    const color = BAG_COLORS[(seed >>> 3) % BAG_COLORS.length];
    parts.push(paint(new RoundedBoxGeometry(BAG.w, BAG.h, BAG.d, 3, 0.03).translate(0, BAG.h / 2, 0), color));
    // klopa a ucho
    parts.push(paint(new RoundedBoxGeometry(BAG.w * 0.98, BAG.h * 0.5, 0.016, 2, 0.007).translate(0, BAG.h * 0.68, BAG.d / 2), color));
    parts.push(paint(new THREE.TorusGeometry(0.075, 0.0065, 6, 16, Math.PI).translate(0, BAG.h - 0.012, 0), '#1c1a18'));
  }
  const g = mergeGeometries(parts.map((p) => { const q = p.index ? p.toNonIndexed() : p; q.deleteAttribute('uv'); return q; }))!;
  for (const p of parts) p.dispose();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: ROUGH[habit], side: habit === 'snack' ? THREE.DoubleSide : THREE.FrontSide });
  applyLampLight(m, 'object');
  const mesh = new THREE.Mesh(g, m);
  mesh.name = `ultra-rider-${habit}`;
  mesh.castShadow = mesh.receiveShadow = true;
  nearShadowOnly(mesh);
  return mesh;
}

const W = new THREE.Vector3(), f = new THREE.Vector3(), n = new THREE.Vector3(), up = new THREE.Vector3(), side = new THREE.Vector3(), q = new THREE.Quaternion(), M = new THREE.Matrix4();
const mouth = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), B = new THREE.Matrix4();
/** jak blízko úst je jídlo v čase `t` (0 v klíně, 1 u úst): sousto jednou za 9–14 s */
export function biteAt(t: number, seed: number): number {
  const cycle = 9 + (seed >>> 5) % 6, s = (((t + (seed >>> 9) % 14) % cycle) + cycle) % cycle;
  return THREE.MathUtils.smootherstep(s, 0, 1.1) * (1 - THREE.MathUtils.smootherstep(s, 1.9, 3.1));
}
/** o kolik se ruka cestou k ústům otočí kolem svislé osy (rad) a o kolik se její dráha vyklene před tělo (m) */
const TURN = 1.5, ARC = 0.1;
/** půl šířky sevřené ruky i s vůlí (m postavy vysoké 1,75 m) */
const HALF_HAND = 0.06;

/** o kolik (m) výš leží dlaně na kabátu: šos nad stehnem a polovina tloušťky dlaně */
const COAT_LIFT = 0.025;

export class RiderHands {
  readonly item: THREE.Mesh | null;
  readonly habit: RiderHabit;

  constructor(private readonly seed: number, private readonly child: boolean, sitting: boolean, habit?: RiderHabit, /** má kabát: dlaně leží na jeho šosu, ne na nohavicích */ private readonly coat = false, /** obrys trupu i s oděvem; předloktí ho obejde */ private readonly trunk?: Trunk) {
    this.habit = habit ?? riderHabit(seed, child);
    this.item = sitting && ITEMS.has(this.habit) ? itemMesh(this.habit as Item, seed) : null;
  }

  /** před pohybem trupu: do telefonu a knihy se kouká, k soustu se hlava trochu skloní; `t` = čas postavy (s), `w` = jak moc už sedí (0–1) */
  look(out: PoseOut, t = 0, w = 1): void {
    const down = w * (this.habit === 'phone' ? 0.34 : this.habit === 'book' ? 0.42 : this.habit === 'snack' ? 0.05 + 0.08 * biteAt(t, this.seed) : 0);
    if (!down) return;
    out.rot[BONE.HEAD * 3] += down; out.rot[BONE.CHEST * 3] += down * 0.15;
  }

  /** má oči na věci v ruce, ne na lidech okolo */
  get reading(): boolean { return this.habit === 'book' || this.habit === 'phone'; }

  /** sedící; vše v měřítku kostry. `w` = jak moc už sedí (0–1): při dosedání a vstávání ruce plynule přejdou ze základní pózy a zpět */
  sit(bones: readonly THREE.Bone[], d: AvatarDims, t = 0, w = 1): void {
    const size = d.height / 1.75, pelvis = bones[BONE.PELVIS], hipY = pelvis.position.y, hipZ = pelvis.position.z, len = d.hipY - d.kneeY;
    const thick = 0.052 * d.height, item = this.item;
    // věc se ukáže, až když jsou ruce skoro na místě
    if (item) item.visible = w > 0.7;
    /** bod na horní ploše stehna `i` v podílu `at` cesty ke kolenu */
    const thigh = (i: number, at: number): [number, number] => {
      const a = pelvis.rotation.x + bones[i ? BONE.R_THIGH : BONE.L_THIGH].rotation.x;
      return [hipY - Math.cos(a) * len * at + thick, hipZ - Math.sin(a) * len * at];
    };
    // noha přes nohu: klín je tam, kde stehna leží na sobě, a ruce patří na horní z nich
    const over = [BONE.L_THIGH, BONE.R_THIGH].findIndex((t) => Math.abs(bones[t].rotation.y) > 0.2);
    const lap = (at: number): [number, number] => (over < 0 ? thigh(0, at) : thigh(over, at));
    const slope = Math.atan2(thigh(0, 1)[0] - thigh(0, 0)[0], thigh(0, 1)[1] - thigh(0, 0)[1]);
    if (item && this.habit === 'bag') {
      const k = this.child ? 0.8 : 1;
      let [y, z] = lap(0.52);
      // u většího břicha stojí taška dál na stehnech, ne v něm
      if (this.trunk) { const front = hipZ + trunkFront(this.trunk, BAG.h * k) + BAG.d * k / 2 + 0.008; if (front > z) [y, z] = lap(0.52 + (front - z) / len); }
      item.position.set(0, y + 0.004, z); item.rotation.set(0, 0, 0); item.scale.setScalar(k);
      for (let i = 0; i < 2; i++) {
        const s = i ? -1 : 1;
        // dlaně leží na víku tašky vedle ucha, prsty přes přední okraj
        W.set(s * 0.124 * k, y + BAG.h * k + 0.045 * size, z - 0.07 * size);
        reachArm(bones, i, W, aimHand(q, bones, i, f.set(0, -0.42, 1).normalize(), n.set(0, -1, -0.42)), w, this.elbow(bones, i, size));
        curlHand(bones, i, 0.45, w);
      }
      return;
    }
    if (item && this.habit === 'book') {
      // kniha nad klínem nakloněná k očím, obě ruce ji podpírají zespodu
      const k = this.child ? 0.85 : 1;
      const [y, near] = lap(0.5);
      // u většího břicha drží knihu o kousek dál, zápěstí by na něm jinak ležela
      const z = !this.trunk ? near : Math.max(near, hipZ + trunkFront(this.trunk, 0.2 * size) + (0.045 + FOREARM) * size - 0.02);
      n.set(0, 0.76, -0.65); up.set(0, 0.65, 0.76); side.set(1, 0, 0);
      item.position.set(0, y + 0.135 * size, z + 0.02); item.scale.setScalar(k);
      item.quaternion.setFromRotationMatrix(M.makeBasis(side.set(-1, 0, 0), up, n));
      for (let i = 0; i < 2; i++) {
        const s = i ? -1 : 1;
        W.copy(item.position).addScaledVector(up, -0.085 * size).addScaledVector(n, -0.03 * size); W.x = s * 0.1 * k;
        reachArm(bones, i, W, aimHand(q, bones, i, f.copy(up).setX(-s * 0.22).normalize(), n), w, this.elbow(bones, i, size));
        curlHand(bones, i, 0.18, w);
      }
      return;
    }
    for (let i = 0; i < 2; i++) {
      const s = i ? -1 : 1;
      if (item && this.habit === 'snack' && i === 1) {
        // pečivo svisle v pravé ruce; horní konec jde k ústům
        // v klidu míří prsty dopředu, u úst doleva a k tváři: ruka drží jídlo zepředu a předloktí jde před tělem
        const bite = biteAt(t, this.seed), yaw = 0.47 + TURN * bite;
        f.set(0.99 * Math.sin(yaw), 0.15 + 0.1 * bite, 0.99 * Math.cos(yaw)).normalize(); n.set(Math.cos(yaw), 0, -Math.sin(yaw)); n.addScaledVector(f, -n.dot(f)).normalize();
        up.crossVectors(f, n).normalize();
        B.identity();
        for (const j of [BONE.PELVIS, BONE.SPINE, BONE.CHEST, BONE.HEAD]) B.multiply(M.compose(bones[j].position, bones[j].quaternion, ONE));
        mouth.set(0, d.chinY - d.neckY + 0.024 * d.height, 0.062 * d.height).applyMatrix4(B).addScaledVector(up, -SNACK.half);
        const [y, z] = over < 0 ? thigh(1, 0.45) : lap(0.45);
        item.position.set(-0.08 * size, y + 0.13 * size, z + 0.04 * size).lerp(mouth, bite); item.position.z += ARC * size * 4 * bite * (1 - bite);
        item.quaternion.setFromRotationMatrix(M.makeBasis(side.crossVectors(up, n), up, n));
        W.copy(item.position).addScaledVector(f, -0.082 * size).addScaledVector(n, -(0.03 + SNACK.r) * size).addScaledVector(up, -0.028 * size);
        reachArm(bones, i, W, aimHand(q, bones, i, f, n), w, 'down');
        curlHand(bones, i, 0.8, w);
        continue;
      }
      const phone = this.habit === 'phone' && i === 1;
      if (phone) {
        // telefon před hrudníkem nad klínem, displejem k očím
        f.set(0.3, 0.62, 0.62).normalize(); n.set(0.12, 0.62, -0.74).normalize();
        { const [y, z] = over < 0 ? thigh(1, 0.5) : lap(0.5); W.set(-0.1 * size, y + 0.115 * size, z + 0.005); }
        reachArm(bones, i, W, aimHand(q, bones, i, f, n), w, this.elbow(bones, i, size));
        curlHand(bones, i, 0.55, w);
        if (item) {
          side.crossVectors(f, n).normalize(); up.crossVectors(n, side).normalize();
          item.quaternion.setFromRotationMatrix(M.makeBasis(side, up, n));
          item.position.copy(W).addScaledVector(up, 0.112 * size).addScaledVector(n, 0.027 * size);
        }
        continue;
      }
      const fold = this.habit === 'lap' || over >= 0;
      const [y, z] = over >= 0 ? lap(0.42) : thigh(i, fold ? 0.68 : 0.56);
      // dlaň dolů podél stehna, nebo jedna přes druhou před břichem, aby předloktí neprošla kabátem
      // rozevřená stehna odnesou dlaně do stran s sebou, stažená k sobě
      const open = s * Math.sin(bones[i ? BONE.R_THIGH : BONE.L_THIGH].rotation.y) * len * 0.56;
      W.set(s * (fold ? 0.07 * size : d.hipX + 0.03 + open), y + ((fold ? (i ? 0.05 : 0.022) : 0.034) + (this.coat ? COAT_LIFT : 0)) * size, z - 0.05);
      // krátké paže opřeného dítěte by byly skoro natažené a loket by neměl kam uhnout břichu: ruce leží blíž
      if (fold && over < 0 && this.trunk && stretch(bones, i, W) > SLACK) {
        const x = W.x, [ny, nz] = thigh(i, 0.5), dy = ny - y, dz = nz - z, y0 = W.y, z0 = W.z, near = (k: number) => W.set(x * (1 + WIDER * k), y0 + dy * k, z0 + dz * k);
        let lo = 0, hi = 1;
        for (let k = 0; k < 6; k++) { const m = (lo + hi) / 2; if (stretch(bones, i, near(m)) > SLACK) lo = m; else hi = m; }
        near(hi);
      }
      f.set(-s * (fold ? 0.95 : 0.22), Math.sin(slope) + 0.02, fold ? 0.5 : 1).normalize();
      reachArm(bones, i, W, aimHand(q, bones, i, f, n.set(0, -1, 0.1)), w, this.elbow(bones, i, size));
      curlHand(bones, i, fold ? 0.22 : 0.12, w);
    }
  }

  /** loket ruky, která sahá do `W`: vzadu, a kde by předloktí šlo trupem, právě o tolik stranou, aby ho minulo */
  private elbow(bones: readonly THREE.Bone[], i: number, size: number): Elbow { return this.trunk ? clearElbow(bones, i, W, this.trunk, FOREARM * size) : 'back'; }

  dispose(): void {
    this.item?.removeFromParent(); this.item?.geometry.dispose(); (this.item?.material as THREE.Material | undefined)?.dispose();
  }
}

/** Stojící se jednou rukou chytí tyče nebo madla; `grip` v soustavě postavy v metrech, `k` = měřítko postavy. Kam nedosáhne, toho se nechytá. */
export function holdOn(bones: readonly THREE.Bone[], d: AvatarDims, k: number, grip: StandGrip): boolean {
  const size = d.height / 1.75;
  let i = grip.x >= 0 ? 0 : 1, over = false;
  if (grip.bar) {
    const h = barHold(grip, d, k), arm = (r: number) => bones[r ? BONE.R_FOREARM : BONE.L_FOREARM].position.length() + bones[ultraBone(r ? 'R_HAND' : 'L_HAND')].position.length();
    if (!reaches(grip, d, arm(h.i), k)) return false;
    ({ i, over } = h); W.set(...h.w); f.set(...h.f); n.set(...h.n);
  } else {
    // na skříňku se nesahá: ruka jde těsně nad ni, nebo pod ni, kam je blíž
    let y = d.shoulderY - 0.1 * d.height;
    if (grip.box) {
      const low = grip.box[0] / k - HALF_HAND * size, high = grip.box[1] / k + HALF_HAND * size;
      if (y > low && y < high) y = high - y <= y - low ? high : low;
    }
    // dlaň míří k tyči zvenku, prsty ji obemknou
    const s = i ? -1 : 1, gx = grip.x / k, gz = grip.z / k;
    n.set(gx - s * d.shoulderX, 0, gz).normalize();
    f.set(-s * n.z, 0.1, s * n.x).normalize();
    W.set(gx, y, gz).addScaledVector(f, -GRIP[0] * size).addScaledVector(n, -(GRIP[1] + 0.014) * size);
  }
  reachArm(bones, i, W, aimHand(q, bones, i, f, n), 1, !grip.bar ? 'hang' : over ? 'down' : 'back');
  curlHand(bones, i, 1.05);
  return true;
}
