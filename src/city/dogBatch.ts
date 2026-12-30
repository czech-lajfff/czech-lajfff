import { applyLampLight } from '../world/lampLight';
import * as T from 'three';
import type { DogCoat } from './dogCoats';
import type { DogPose } from './dogPose';
import { DOG_BONES, type DogForm, type DogType } from './dogRig';

// Jediná nestínovaná dávka pro těla, vodítka i rekvizity. Jeden díl = dvacet trojúhelníků.
const CAP = 1024;
const B = (n: (typeof DOG_BONES)[number]) => DOG_BONES.indexOf(n);
const CHEST = B('chest'), PELVIS = B('pelvis'), NECK = B('neck'), HEAD = B('head'), TAIL = B('tailA'), TIP = B('tailB');
const LEGS = (['fl', 'fr', 'hl', 'hr'] as const).map((n) => [B(`${n}Upper`), B(`${n}Lower`), B(`${n}Paw`)]);
const DARK = 0x211c1a;
interface P { x: number; y: number; z: number }

export class DogBatch {
  readonly mesh: T.InstancedMesh;
  private obj = new T.Object3D();
  private color = new T.Color();
  private up = new T.Vector3(0, 1, 0);
  private dir = new T.Vector3();
  private a: P = { x: 0, y: 0, z: 0 };
  private b: P = { x: 0, y: 0, z: 0 };
  constructor() {
    // dvacetistěn s hladkými normálami působí jako oblé tělo za stejný počet trojúhelníků
    const geo = new T.IcosahedronGeometry(1, 0);
    geo.setAttribute('normal', geo.getAttribute('position').clone());
    const mat = new T.MeshLambertMaterial();
    applyLampLight(mat, 'object');
    this.mesh = new T.InstancedMesh(geo, mat, CAP);
    this.mesh.name = 'Psi, vodítka a stopy';
    this.mesh.count = 0;
    // barva instancí hned (ostatní zůstávají bílé): příprava přeloží stejný program jako první kreslení
    this.mesh.setColorAt(0, this.color.setRGB(1, 1, 1));
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  }
  begin() {
    this.mesh.count = 0;
  }
  finish() {
    this.mesh.visible = this.mesh.count > 0;
    if (!this.mesh.visible) return;
    for (const attr of [this.mesh.instanceMatrix, this.mesh.instanceColor]) {
      if (!attr) continue;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, this.mesh.count * attr.itemSize);
      attr.needsUpdate = true;
    }
  }
  private put(color: number) {
    const i = this.mesh.count;
    if (i >= CAP) return;
    this.obj.updateMatrix();
    this.mesh.setMatrixAt(i, this.obj.matrix);
    this.mesh.setColorAt(i, this.color.setHex(color));
    this.mesh.count++;
  }
  part(x: number, y: number, z: number, w: number, h: number, l: number, yaw: number, color: number) {
    this.obj.position.set(x, y, z);
    this.obj.scale.set(w, h, l);
    this.obj.rotation.set(0, yaw, 0);
    this.put(color);
  }
  /** protažený díl od `a` k `b`; `w` do stran, `d` napříč */
  private limb(a: P, b: P, w: number, d: number, color: number, over = 1.12) {
    this.dir.set(b.x - a.x, b.y - a.y, b.z - a.z);
    const l = this.dir.length() || 1e-4;
    this.obj.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    this.obj.scale.set(w, (l / 2) * over + Math.min(w, d) * 0.55, d);
    this.obj.quaternion.setFromUnitVectors(this.up, this.dir.divideScalar(l));
    this.put(color);
  }
  /** prověšené vodítko ze tří dílů */
  leash(a: P, b: P, sag: number) {
    const from = { ...a }, to = { x: 0, y: 0, z: 0 };
    for (let i = 1; i <= 3; i++) {
      const t = i / 3;
      to.x = a.x + (b.x - a.x) * t; to.y = a.y + (b.y - a.y) * t - 4 * sag * t * (1 - t); to.z = a.z + (b.z - a.z) * t;
      this.limb(from, to, 0.011, 0.011, 0x743c2e, 1.15);
      Object.assign(from, to);
    }
  }
  ball(x: number, y: number, z: number) {
    // Keep the bright ball legible in flight and in the dog's mouth within the existing instanced batch.
    this.part(x, y, z, 0.075, 0.075, 0.075, 0, 0xc3d64e);
  }
  /** jednoduchý pes v téže póze jako podrobný: 21 dílů zblízka, 13 zdálky */
  animal(x: number, y: number, z: number, h: number, f: DogForm, p: DogPose, coat: DogCoat, type: DogType, far: boolean) {
    const saddle = type === 'shepherd', spotted = type === 'mutt';
    const c = Math.cos(h), s = Math.sin(h), { a, b } = this, r = f.bones, k = f.size;
    const put = (o: P, on: number, px: number, py: number, pz: number) => {
      p.point(on, [px, py, pz], o);
      const lx = o.x, lz = o.z; o.x = x + c * lx + s * lz; o.y += y; o.z = z - s * lx + c * lz;
    };
    const seg = (on: number, pa: ArrayLike<number>, to: number, pb: ArrayLike<number>, w: number, d: number, color: number, over = 1.12) => { put(a, on, pa[0], pa[1], pa[2]); put(b, to, pb[0], pb[1], pb[2]); this.limb(a, b, w, d, color, over); };
    // hrudník, bedra a záď
    const back = saddle ? coat.dark : coat.base, [, cy, cz] = r[CHEST], [, py, pz] = r[PELVIS], mid = (cz + pz) / 2;
    seg(CHEST, [0, cy, cz + k.deep * 0.35], CHEST, [0, cy, mid - (cz - pz) * 0.2], k.wide * 1.12, k.deep * 1.08, coat.base, 1.4);
    seg(CHEST, [0, cy + k.deep * (saddle ? 0.3 : 0.16), cz * (saddle ? 1.05 : 0.6)], PELVIS, [0, py + k.belly * (saddle ? 0.2 : 0.08), pz], k.wide * 1.1, k.belly * 1.04, spotted ? coat.dark : back, 1.3);
    seg(PELVIS, [0, py, pz + k.belly * 0.6], PELVIS, [0, py - k.belly * 0.05, pz - k.belly * 0.45], k.wide * 1.1, k.belly * 1.08, coat.base, 1.45);
    // krk, hlava, tlama, čenich a uši
    const nose = f.nose.at, eye = f.eye.at, skull = [0, eye[1] - k.head * 0.05, eye[2] - k.head * 0.75];
    seg(CHEST, [0, r[NECK][1] - k.deep * 0.1, r[NECK][2]], HEAD, r[HEAD], k.neck * 1.05, k.neck * 1.2, back);
    seg(HEAD, r[HEAD], HEAD, [0, skull[1], skull[2] + k.head * 0.35], k.head * 1.02, k.head * 1.08, spotted ? coat.dark : coat.base, 1);
    seg(HEAD, [0, skull[1] - k.head * 0.35, skull[2] + k.head * 0.4], HEAD, [0, nose[1] - k.snout * 0.75, nose[2] - k.snout * 0.6], k.snout * 1.2, k.snout * 1.45, coat.light, 1.05);
    put(a, HEAD, nose[0], nose[1], nose[2]); this.part(a.x, a.y, a.z, k.snout * 0.6, k.snout * 0.5, k.snout * 0.5, h, DARK);
    for (const q of [-1, 1]) {
      const ex = q * k.head * 0.75, ey = skull[1] + k.head * 0.55;
      seg(HEAD, [ex, ey, skull[2]], HEAD, k.drop ? [ex * 1.45, ey - k.ear, skull[2] + 0.004] : [ex * 1.1, ey + k.ear * 0.85, skull[2]], k.ear * 0.16, k.ear * 0.3, coat.dark, 0.95);
      if (!far) { put(a, HEAD, q * eye[0], eye[1], eye[2]); this.part(a.x, a.y, a.z, f.eye.r * 1.25, f.eye.r * 1.25, f.eye.r * 1.25, h, DARK); }
    }
    seg(TAIL, r[TAIL], TAIL, r[TIP], k.tailR * 1.1, k.tailR * 1.25, spotted || saddle ? coat.dark : coat.base);
    if (!far) seg(TIP, r[TIP], TIP, k.tail, k.tailR * 0.95, k.tailR * 1.15, coat.base);
    for (const [up, lo, paw] of LEGS) {
      const front = up === LEGS[0][0] || up === LEGS[1][0], foot = r[paw];
      if (far) { seg(up, r[lo], paw, [foot[0], foot[1] * 0.6, foot[2]], k.leg * 1.15, k.leg * 1.2, coat.light, 1.2); continue; }
      seg(up, r[up], up, r[lo], k.leg * 1.6, front ? k.deep * 0.4 : k.belly * 0.62, coat.base);
      seg(lo, r[lo], paw, [foot[0], foot[1] * 0.6, foot[2] + k.leg * 0.6], k.leg * 1.05, k.leg * 1.1, coat.light, 1.05);
    }
  }
}
