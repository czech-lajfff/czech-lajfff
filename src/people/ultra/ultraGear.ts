// Výstroj postav Ultra: služební čepice, přilby, vesta, opasek, vysílačka, boxerské rukavice. Rozměry se berou ze sítě
// těla (hlava, hrudník, pas), takže výstroj sedí na každém z osmi těl. Žádné znaky, nápisy ani značky.
import * as THREE from 'three';
import { applyLampLight } from '../../world/lampLight';
import { BONE, type AvatarDims } from '../../player/avatarPose';
import { PART } from '../rig';
import type { UltraBodyData } from './ultraAssets';
import { ultraBone } from './ultraRig';
import type { UltraGear } from './ultraGearLook';

/** hlava v klidové póze: poloosy čela, střed, temeno a výška očí (metry) */
export interface HeadFit { rx: number; rz: number; z: number; ears: number; top: number; eye: number; eyeX: number; eyeZ: number; chin: number }

type Positions = Pick<THREE.BufferAttribute, 'count' | 'getX' | 'getY' | 'getZ'>;

export function fitHead(skin: Positions, eye: readonly number[], chin: number): HeadFit {
  let rx = 0, back = Infinity, front = -Infinity, ears = 0, top = 0;
  for (let i = 0; i < skin.count; i++) {
    const x = Math.abs(skin.getX(i)), y = skin.getY(i) - eye[1], z = skin.getZ(i);
    if (y < -0.06) continue;
    top = Math.max(top, y);
    ears = Math.max(ears, x);
    if (y > 0.035 && y < 0.08) { rx = Math.max(rx, x); back = Math.min(back, z); front = Math.max(front, z); }
  }
  return { rx, rz: (front - back) / 2, z: (front + back) / 2, ears, top: top + eye[1], eye: eye[1], eyeX: Math.abs(eye[0]), eyeZ: eye[2], chin };
}

/** síť z mřížek bodů a kvádrů s barvami vrcholů */
export class Sheet {
  private p: number[] = [];
  private m: number[] = [];
  private shine = 0;
  private c: number[] = [];
  private i: number[] = [];

  /** kovovost dalších dílů 0–1 */
  metal(k: number): this { this.shine = k; return this; }

  grid(cols: number, rows: number, color: THREE.ColorRepresentation, at: (u: number, v: number) => readonly [number, number, number]): this {
    const base = this.p.length / 3, k = new THREE.Color(color);
    for (let r = 0; r <= rows; r++) for (let q = 0; q <= cols; q++) { this.p.push(...at(q / cols, r / rows)); this.c.push(k.r, k.g, k.b); this.m.push(this.shine); }
    for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
      const a = base + r * (cols + 1) + q, b = a + cols + 1;
      this.i.push(a, b, a + 1, a + 1, b, b + 1);
    }
    return this;
  }

  add(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, m?: THREE.Matrix4): this {
    if (m) g.applyMatrix4(m);
    const base = this.p.length / 3, k = new THREE.Color(color), p = g.getAttribute('position'), idx = g.getIndex();
    for (let i = 0; i < p.count; i++) { this.p.push(p.getX(i), p.getY(i), p.getZ(i)); this.c.push(k.r, k.g, k.b); this.m.push(this.shine); }
    for (let i = 0, n = idx ? idx.count : p.count; i < n; i++) this.i.push(base + (idx ? idx.getX(i) : i));
    g.dispose();
    return this;
  }

  build(offset: readonly number[]): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    if (this.m.some((v) => v > 0)) g.setAttribute('aMetal', new THREE.Float32BufferAttribute(this.m, 1));
    g.setIndex(this.i);
    g.translate(-offset[0], -offset[1], -offset[2]);
    g.computeVertexNormals();
    return g;
  }
}

const TAU = Math.PI * 2, DEG = Math.PI / 180;
const smooth = THREE.MathUtils.smoothstep;

/** skořepina přes hlavu: od temene po `low(azimut)` (0 = čelo), s tloušťkou a zavřeným okrajem */
export function dome(s: Sheet, f: HeadFit, rx: number, gap: number, thick: number, low: (az: number) => number, color: string, pad: (az: number, th: number) => number = () => 1): void {
  const y0 = f.eye + 0.03, ry = f.top + gap - y0, rz = f.rz + gap;
  const at = (az: number, th: number, o: number): [number, number, number] => {
    const under = Math.max(0, th - Math.PI / 2), r = th < Math.PI / 2 ? Math.sin(th) : 1 - 0.09 * under * under;
    return [(rx + o) * r * Math.sin(az), th < Math.PI / 2 ? y0 + (ry + o) * Math.cos(th) : y0 - under * 0.1, f.z + (rz + o) * r * Math.cos(az)];
  };
  s.grid(96, 26, color, (u, v) => at(u * TAU, v * low(u * TAU), thick * pad(u * TAU, v * low(u * TAU))));
  s.grid(96, 26, color, (u, v) => at(-u * TAU, v * low(-u * TAU), 0));
  s.grid(96, 3, color, (u, v) => at(u * TAU, low(u * TAU) + Math.sin(v * Math.PI) * 0.05, thick * pad(u * TAU, low(u * TAU)) * (1 - v)));
}
/** odchylka od čela 0–π */
export const aside = (az: number): number => Math.abs(az - TAU * Math.round(az / TAU));

/** polstrování chrániče: čelo, tváře, týl a temeno oddělené prošitím */
function padding(az: number, th: number): number {
  const a = aside(az), dip = (d: number) => Math.exp(-((d / (5 * DEG)) ** 2));
  const seam = Math.max(dip(th - 40 * DEG), th > 40 * DEG ? Math.max(dip(a - 58 * DEG), dip(a - 128 * DEG)) : 0);
  return (1 + 0.35 * smooth(th, 40 * DEG, 70 * DEG)) * (1 - 0.75 * seam);
}

function chinStrap(s: Sheet, f: HeadFit, color: string): void {
  const curve = new THREE.CatmullRomCurve3([[-1.02, f.eye - 0.005, 0], [-0.98, f.eye - 0.055, 0.012], [-0.66, f.chin + 0.004, 0.03], [0, f.chin - 0.012, 0.05], [0.66, f.chin + 0.004, 0.03], [0.98, f.eye - 0.055, 0.012], [1.02, f.eye - 0.005, 0]]
    .map(([x, y, z]) => new THREE.Vector3(x * (f.rx + 0.012), y, f.z + z)));
  s.add(new THREE.TubeGeometry(curve, 36, 0.0055, 5), color);
}

/** kšilt: oblouk od `r` ven, s mírným sklonem */
export function peak(s: Sheet, f: HeadFit, y: number, gap: number, reach: number, drop: number, half: number, color: string): void {
  const at = (u: number, v: number, dy: number): [number, number, number] => {
    const a = (u * 2 - 1) * half, edge = Math.max(0, Math.cos((u * 2 - 1) * Math.PI / 2)) ** 0.6, out = v * reach * edge;
    return [(f.rx + gap + out * 0.55) * Math.sin(a), y - (drop * v * v + 0.006 * v) * edge + dy, f.z + (f.rz + gap) * Math.cos(a) + out];
  };
  s.grid(20, 6, color, (u, v) => at(1 - u, v, 0.0025)).grid(20, 6, color, (u, v) => at(u, v, -0.0025)).grid(20, 1, color, (u, v) => at(1 - u, 1, 0.0025 - v * 0.005));
}

/** čepice stráže: nízká válcová, dopředu skloněná, s koženým řemínkem a hladkou kokardou ve výložkové barvě */
export function guardCap(f: HeadFit, color: string, facing: string, offset: readonly number[]): THREE.BufferGeometry {
  const s = new Sheet(), y = f.eye + 0.048, tall = Math.max(0.082, f.top + 0.014 - y);
  cap(s, f, color, facing, [[0.009, 0, 0], [0.0105, 0.024, 0], [0.0095, 0.025, 0], [0.0125, tall * 0.5, -0.003], [0.0115, tall * 0.86, -0.007], [0.0105, tall + 0.01, -0.01], [0.006, tall + 0.014, -0.01], [-0.02, tall + 0.01, -0.007], [-f.rx, tall + 0.009, -0.002]]);
  s.grid(28, 2, '#1d1511', (u, v) => { const a = (u * 2 - 1) * 68 * DEG, g = 0.0125 + 0.002 * Math.sin(v * Math.PI); return [(f.rx + g) * Math.sin(a), y + 0.0145 - v * 0.007, f.z + (f.rz + g) * Math.cos(a)]; });
  const at = new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, y + tall * 0.55, f.z + f.rz + 0.0135);
  s.add(new THREE.CylinderGeometry(0.0125, 0.0135, 0.004, 20), facing, at).metal(0.8).add(new THREE.CylinderGeometry(0.0055, 0.0065, 0.007, 16), '#b4b6b4', at).metal(0);
  return s.build(offset);
}

/** čepice s kšiltem; `shape` = [odsazení od hlavy, výška, zvednutí vpředu], první dvojice je obruba */
function cap(s: Sheet, f: HeadFit, color: string, band: string, shape?: readonly (readonly number[])[]): void {
  // výchozí: rovná obruba, nad ní dýnko rozšířené do stran a zvednuté nad čelem
  const y = f.eye + 0.048, tall = Math.max(0.082, f.top + 0.014 - y);
  const ring = (gap: number, h: number, lift: number) => (u: number): [number, number, number] => {
    const a = u * TAU;
    return [(f.rx + gap) * Math.sin(a), y + h + lift * Math.cos(a), f.z + (f.rz + gap + 0.009 * Math.max(0, -Math.cos(a))) * Math.cos(a)];
  };
  const profile = shape ?? [[0.009, 0, 0], [0.01, 0.034, 0], [0.0135, 0.036, 0], [0.03, tall * 0.62, 0.008], [0.041, tall * 0.84, 0.013], [0.041, tall * 0.92, 0.015], [0.032, tall * 0.98, 0.015], [-0.02, tall + 0.002, 0.012], [-f.rx, tall + 0.004, 0.006]];
  const rings = profile.map(([gap, h, lift]) => ring(gap, h, lift));
  // jedna síť na barvu, aby se dýnko stínovalo hladce
  const loft = (from: number, to: number, c: string) => s.grid(64, (to - from) * 3, c, (u, v) => {
    const f = (1 - v) * (to - from), k = Math.min(to - from - 1, Math.floor(f)), t = f - k, a = rings[from + k](u), b = rings[from + k + 1](u);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  });
  loft(0, 1, band); loft(1, 8, color);
  peak(s, f, y + 0.004, 0.009, 0.05, 0.02, 62 * DEG, '#07090c');
}

function headGear(kind: NonNullable<UltraGear['head']>, f: HeadFit, color: string, offset: readonly number[]): THREE.BufferGeometry {
  const s = new Sheet();
  if (kind === 'service') {
    cap(s, f, color, '#0c1420');
    const y = f.eye + 0.048;
    // šňůra nad kšiltem
    s.grid(24, 1, '#8d949a', (u, v) => { const a = (1 - u * 2) * 66 * DEG; return [(f.rx + 0.0125) * Math.sin(a), y + 0.007 + v * 0.006, f.z + (f.rz + 0.0125) * Math.cos(a)]; });
  } else if (kind === 'helmet') {
    dome(s, f, f.rx + 0.014, 0.014, 0.014, (az) => (80 + 32 * smooth(aside(az), 35 * DEG, 80 * DEG)) * DEG, color);
    chinStrap(s, f, '#22262a');
  } else if (kind === 'guard') {
    dome(s, f, f.ears + 0.004, 0.012, 0.02, (az) => (68 + 78 * smooth(aside(az), 46 * DEG, 66 * DEG)) * DEG, color, padding);
    chinStrap(s, f, color);
  } else if (kind === 'fire') {
    // zásahová přilba: skořepina přes spánky, obvodová krempa vzadu delší, zvednutý štít a látkový límec na krk
    dome(s, f, f.ears + 0.008, 0.024, 0.012, (az) => (74 + 24 * smooth(aside(az), 50 * DEG, 100 * DEG)) * DEG, color);
    const y = f.eye + 0.03, rim = (u: number, out: number, dy: number): [number, number, number] => {
      const az = u * TAU, back = smooth(aside(az), 90 * DEG, 170 * DEG), wide = out * (0.022 + 0.03 * back + 0.012 * Math.max(0, Math.cos(az)));
      return [(f.ears + 0.018 + wide) * Math.sin(az), y + 0.02 - 0.034 * smooth(aside(az), 50 * DEG, 100 * DEG) - out * (0.006 + 0.014 * back) + dy, f.z + (f.rz + 0.034 + wide) * Math.cos(az)];
    };
    s.grid(72, 3, color, (u, v) => rim(u, v, 0.002)).grid(72, 3, color, (u, v) => rim(1 - u, v, -0.002)).grid(72, 1, color, (u, v) => rim(u, 1, 0.002 - v * 0.004));
    s.grid(40, 6, '#23272c', (u, v) => { const az = (u * 2 - 1) * 62 * DEG, r = 0.043 - 0.03 * v; return [(f.ears + r) * Math.sin(az), y + 0.03 + v * 0.055, f.z + (f.rz + r + 0.012) * Math.cos(az)]; });
    s.grid(40, 6, '#262a33', (u, v) => { const az = Math.PI + (u * 2 - 1) * 82 * DEG; return [(f.ears + 0.012 + 0.012 * v) * Math.sin(az), y - 0.01 - v * 0.13, f.z + (f.rz + 0.018 + 0.006 * v) * Math.cos(az)]; });
    chinStrap(s, f, '#1a1c1f');
  } else {
    // pracovní čepice s krátkým kšiltem
    dome(s, f, f.rx + 0.012, 0.016, 0.004, (az) => (72 + 14 * smooth(aside(az), 40 * DEG, 100 * DEG)) * DEG, color);
    peak(s, f, f.eye + 0.066, 0.008, 0.045, 0.014, 56 * DEG, color);
  }
  return s.build(offset);
}

/** celoobličejová maska: tmavý zorník, pryžový okraj, plicní automatika a pásky dozadu */
function breathingMask(f: HeadFit, offset: readonly number[]): THREE.BufferGeometry {
  const s = new Sheet(), top = f.eye + 0.045, low = f.chin - 0.006, mid = (top + low) / 2, tall = (top - low) / 2, z0 = f.eyeZ - 0.055;
  const at = (a: number, r: number, out: number): [number, number, number] => {
    const x = Math.sin(a) * r, y = Math.cos(a) * r;
    return [x * (f.rx * 0.9 + out), mid + y * (tall + out), z0 + Math.sqrt(Math.max(0, 1 - r * r * 0.86)) * (0.115 + out)];
  };
  s.grid(40, 10, '#1b2328', (u, v) => at(u * TAU, 1 - v, 0));
  s.grid(40, 6, '#0e0f10', (u, v) => { const [x, y, z] = at(u * TAU, 1, 0.002 + 0.006 * Math.sin(v * Math.PI)); return [x, y, z + 0.012 - v * 0.03]; });
  s.add(new THREE.CylinderGeometry(0.024, 0.03, 0.04, 20), '#2b2f33', new THREE.Matrix4().makeRotationX(Math.PI / 2 + 0.35).setPosition(0, mid - tall * 0.55, z0 + 0.118));
  for (const y of [mid + tall * 0.45, mid - tall * 0.2]) for (const side of [1, -1]) s.grid(10, 1, '#121314', (u, v) => {
    const az = side * (62 + u * 118) * DEG;
    return [(f.ears + 0.004) * Math.sin(az), y + (v - 0.5) * 0.014, f.z + (f.rz + 0.006) * Math.cos(az)];
  });
  return s.build(offset);
}

/** dýchací přístroj: láhev a nosič na zádech, popruhy přes ramena podle povrchu oděvu */
function airPack(garment: THREE.BufferGeometry, shoulder: number, k: number, offset: readonly number[]): THREE.BufferGeometry {
  const p = garment.getAttribute('position'), meta = garment.getAttribute('aMeta'), s = new Sheet(), x0 = 0.088 * k;
  const surface = (x: number, y: number, front: number): number => {
    let z = 0;
    for (let i = 0; i < p.count; i++) if (meta.getX(i) !== PART.SLEEVE && Math.abs(p.getX(i) - x) < 0.025 && Math.abs(p.getY(i) - y) < 0.025) z = Math.max(z, p.getZ(i) * front);
    return z * front;
  };
  let crest = -Infinity, crestZ = 0;
  for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i) - x0) < 0.025 && p.getY(i) > crest) { crest = p.getY(i); crestZ = p.getZ(i); }
  const path: THREE.Vector3[] = [], out = 0.014;
  for (const d of [0.34, 0.26, 0.18, 0.1]) path.push(new THREE.Vector3(0, shoulder - d * k, surface(x0, shoulder - d * k, 1) + out));
  path.push(new THREE.Vector3(0, crest + out, crestZ));
  for (const d of [0.1, 0.18, 0.26]) path.push(new THREE.Vector3(0, shoulder - d * k, surface(x0, shoulder - d * k, -1) - out));
  const curve = new THREE.CatmullRomCurve3(path), point = new THREE.Vector3();
  for (const side of [1, -1]) s.grid(3, 48, '#17191b', (u, v) => { curve.getPoint(v, point); return [side * x0 + (u - 0.5) * 0.044, point.y, point.z]; });
  const back = Math.min(surface(0, shoulder - 0.12 * k, -1), surface(0.05, shoulder - 0.25 * k, -1)), mid = shoulder - 0.2 * k;
  s.add(new THREE.BoxGeometry(0.2, 0.42 * k, 0.018), '#1c1f22', new THREE.Matrix4().makeTranslation(0, mid, back - 0.016));
  const z = back - 0.094;
  s.add(new THREE.CapsuleGeometry(0.066, 0.3 * k, 8, 28), '#c8b64a', new THREE.Matrix4().makeTranslation(0, mid + 0.03, z));
  for (const y of [0.13, -0.06]) s.add(new THREE.CylinderGeometry(0.0675, 0.0675, 0.03, 28, 1, true), '#141618', new THREE.Matrix4().makeTranslation(0, mid + y * k, z));
  s.metal(0.7).add(new THREE.CylinderGeometry(0.016, 0.02, 0.06, 14), '#9a9ea2', new THREE.Matrix4().makeTranslation(0, mid - 0.2 * k - 0.01, z)).metal(0);
  // tlakoměr na levém popruhu
  s.add(new THREE.CylinderGeometry(0.02, 0.02, 0.014, 18), '#101214', new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(x0, shoulder - 0.24 * k, surface(x0, shoulder - 0.24 * k, 1) + out + 0.008));
  return s.build(offset);
}

/** povrch oděvu v dané výšce a azimutu kolem svislé osy trupu (rukávy se nepočítají) */
export function probe(part: { position: Positions; meta: Pick<THREE.BufferAttribute, 'getX'> }, y: number, az: number): { r: number; z0: number } {
  const p = part.position, sx = Math.sin(az), cz = Math.cos(az);
  let lo = Infinity, hi = -Infinity;
  const near: number[] = [];
  for (let i = 0; i < p.count; i++) if (Math.abs(p.getY(i) - y) < 0.025 && part.meta.getX(i) !== PART.SLEEVE) { near.push(i); lo = Math.min(lo, p.getZ(i)); hi = Math.max(hi, p.getZ(i)); }
  const z0 = near.length ? (lo + hi) / 2 : 0;
  let r = 0;
  for (const i of near) {
    const x = p.getX(i), z = p.getZ(i) - z0;
    if (Math.abs(x * cz - z * sx) < 0.025) r = Math.max(r, x * sx + z * cz);
  }
  return { r, z0 };
}

const material = (roughness: number): THREE.MeshStandardMaterial => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness, side: THREE.DoubleSide });
  applyLampLight(m, 'object');
  return m;
};

/** pevné kusy výstroje na kostech; pružné (vesta, opasek, reflexní pruhy) dělá UltraFigure z oděvu */
export class UltraGearMeshes {
  readonly meshes: THREE.Mesh[] = [];

  constructor(gear: UltraGear, body: UltraBodyData, bones: readonly THREE.Bone[], dims: AvatarDims, torso: string | undefined) {
    const rest = body.bones, put = (bone: number, geometry: THREE.BufferGeometry, name: string, roughness: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(geometry, material(roughness));
      mesh.name = `ultra-gear-${name}`;
      mesh.castShadow = mesh.receiveShadow = true;
      bones[bone].add(mesh);
      this.meshes.push(mesh);
      return mesh;
    };
    if (gear.head) {
      const fit = fitHead(body.parts.get('skin')!.geometry.getAttribute('position') as THREE.BufferAttribute, rest[ultraBone('L_EYE')], dims.chinY);
      put(BONE.HEAD, headGear(gear.head, fit, gear.headColor ?? '#1b2c44', rest[BONE.HEAD]), 'head', gear.head === 'helmet' || gear.head === 'fire' ? 0.35 : gear.head === 'guard' ? 0.68 : 0.8);
    }
    const garment = torso ? body.parts.get(torso)?.geometry : undefined;
    if (gear.breathing) {
      const f = fitHead(body.parts.get('skin')!.geometry.getAttribute('position') as THREE.BufferAttribute, rest[ultraBone('L_EYE')], dims.chinY);
      put(BONE.HEAD, breathingMask(f, rest[BONE.HEAD]), 'mask', 0.22);
      if (garment) put(BONE.CHEST, airPack(garment, rest[BONE.L_UPPER_ARM][1], dims.height / 1.78, rest[BONE.CHEST]), 'air-pack', 0.5);
    }
    if (gear.duty && garment) {
      const part = { position: garment.getAttribute('position') as THREE.BufferAttribute, meta: garment.getAttribute('aMeta') as THREE.BufferAttribute };
      const shoulder = rest[BONE.L_UPPER_ARM][1], k = dims.height / 1.78;
      /** soustava na povrchu: +z ven z těla */
      const on = (y: number, az: number, out: number): THREE.Matrix4 => {
        const { r, z0 } = probe(part, y, az);
        return new THREE.Matrix4().makeRotationY(az).setPosition(Math.sin(az) * (r + out), y, z0 + Math.cos(az) * (r + out));
      };
      const box = (s: Sheet, m: THREE.Matrix4, w: number, h: number, d: number, c: string, x = 0, y = 0, z = 0) => s.add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c, m);
      const chest = new Sheet(), left = on(shoulder - 0.13 * k, 38 * DEG, 0.002), right = on(shoulder - 0.12 * k, -40 * DEG, 0.009);
      if (gear.rank) {
        box(chest, left, 0.062, 0.012 + gear.rank * 0.011, 0.004, gear.duty === 'police' ? '#0b1119' : '#1c2c3a');
        for (let i = 0; i < gear.rank; i++) box(chest, left, 0.048, 0.0055, 0.003, '#d5dade', 0, (i - (gear.rank - 1) / 2) * 0.011, 0.003);
      }
      // vysílačka s krátkou anténou
      box(chest, right, 0.05, 0.078, 0.02, '#14171a'); box(chest, right, 0.034, 0.024, 0.003, '#2c3338', 0, 0.018, 0.011);
      box(chest, right, 0.009, 0.06, 0.009, '#0d0f11', 0.016, 0.066, 0);
      put(BONE.CHEST, chest.build(rest[BONE.CHEST]), 'chest', 0.55);
      if (gear.duty === 'police') {
        const belt = new Sheet(), y = beltHeight(body, dims);
        box(belt, on(y, 0, 0.009), 0.052, 0.04, 0.007, '#9a9fa3');
        for (const [az, w, h] of [[42, 0.05, 0.062], [-44, 0.036, 0.075], [74, 0.055, 0.085], [-150, 0.07, 0.06]]) {
          const m = on(y - 0.012, az * DEG, 0.02);
          box(belt, m, w, h, 0.028, '#101113'); box(belt, m, w + 0.003, h * 0.4, 0.004, '#1b1d20', 0, h * 0.3, 0.014);
        }
        put(BONE.PELVIS, belt.build(rest[BONE.PELVIS]), 'belt', 0.5);
      }
    }
    for (const [i, bone] of [BONE.L_FOREARM, BONE.R_FOREARM].entries()) {
      const sign = i ? -1 : 1, tilt = dims.armTilt;
      const along = (mesh: THREE.Mesh, d: number) => { mesh.position.set(sign * Math.sin(tilt) * d, -Math.cos(tilt) * d, 0); mesh.rotation.z = sign * tilt; };
      if (gear.gloves) {
        // čalouněná pěst, palec na vnitřní straně, manžeta přes zápěstí
        const s = new Sheet(), ball = (x: number, y: number, z: number, a: number, b: number, c: number) => s.add(new THREE.SphereGeometry(1, 24, 16), gear.gloves!, new THREE.Matrix4().makeScale(a, b, c).setPosition(x, y, z));
        ball(0, -0.105, 0.004, 0.06, 0.082, 0.072); ball(0, -0.05, 0, 0.05, 0.07, 0.056); ball(-sign * 0.026, -0.075, 0.052, 0.033, 0.062, 0.036);
        s.add(new THREE.CylinderGeometry(0.044, 0.05, 0.085, 24, 1, true).translate(0, 0.035, 0), gear.gloves).add(new THREE.CylinderGeometry(0.0475, 0.0485, 0.03, 24, 1, true).translate(0, 0.03, 0), '#e8e6e0');
        along(put(bone, s.build([0, 0, 0]), 'glove', 0.38), dims.forearm);
      }
    }
    if (gear.baton) {
      // svítící hůl v sevřené pravé ruce, šikmo před předloktím
      const palm = body.palm.R, s = new Sheet();
      s.add(new THREE.CylinderGeometry(0.014, 0.014, 0.13, 12), '#15181b').add(new THREE.CylinderGeometry(0.0165, 0.0165, 0.02, 12).translate(0, 0.07, 0), '#2a2e32');
      const pose = (mesh: THREE.Object3D) => {
        mesh.position.set(palm[0] * 0.026, -0.082 + palm[1] * 0.026, palm[2] * 0.026);
        mesh.rotation.set(Math.PI / 2 + 0.55, 0, 0);
      };
      const grip = put(ultraBone('R_HAND'), s.build([0, 0, 0]), 'baton', 0.6);
      pose(grip);
      const light = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.013, 0.33, 14).translate(0, 0.245, 0), new THREE.MeshBasicMaterial({ color: '#ffe9a0', toneMapped: false }));
      light.name = 'ultra-gear-baton-light';
      grip.add(light);
      this.meshes.push(light);
    }
  }

  dispose(): void {
    for (const m of this.meshes) { m.removeFromParent(); m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
    this.meshes.length = 0;
  }
}

/** výška služebního opasku přes košili (klidová póza) */
export function beltHeight(body: UltraBodyData, dims: AvatarDims): number { return body.bones[BONE.PELVIS][1] + 0.075 * dims.height / 1.78; }
