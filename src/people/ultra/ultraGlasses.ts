// Dioptrické brýle postav Ultra: obruba, nosník a stranice podle hlavy těla; jeden díl na kosti hlavy, bez značek.
import * as THREE from 'three';
import { BONE } from '../../player/avatarPose';
import type { UltraBodyData } from './ultraAssets';
import { Sheet } from './ultraGear';
import { trimMaterial } from './ultraMaterials';
import { atOnce } from './ultraPace';
import { ultraBone } from './ultraRig';
import { smoothstep } from '../../core/util';
import { bodyCaches } from './ultraBuild';

export type GlassesKind = 'round' | 'square' | 'wire' | 'sun';
/** šířka a výška očnice a tloušťka obruby v násobcích poloviční rozteče očí, hranatost, barva, kov */
const FRAMES: Record<GlassesKind, { w: number; h: number; t: number; p: number; color: string; metal: number }> = {
  round: { w: 0.74, h: 0.66, t: 0.05, p: 2.1, color: '#3a261a', metal: 0 },
  square: { w: 0.74, h: 0.58, t: 0.06, p: 3.6, color: '#15161a', metal: 0 },
  wire: { w: 0.74, h: 0.56, t: 0.026, p: 2.7, color: '#8d8f93', metal: 1 },
  sun: { w: 0.77, h: 0.68, t: 0.06, p: 2.8, color: '#17171a', metal: 0 },
};
const cache = new Map<string, THREE.BufferGeometry>(), steps = new Map<string, number>();
bodyCaches.push(cache);
/** střed očnice od osy obličeje: brýle širší než rozteč očí nechávají místo kořeni nosu */
const CENTER = 1.08;
const power = (v: number, p: number): number => Math.sign(v) * Math.abs(v) ** (2 / p);
/** obrys očnice v násobcích poloviční rozteče očí od oka; `r` = 1 na střednici obruby */
const rimAt = (kind: GlassesKind, angle: number, r = 1): [number, number] => { const f = FRAMES[kind]; return [CENTER + power(Math.cos(angle), f.p) * f.w * r, -0.08 + power(Math.sin(angle), f.p) * f.h * r]; };
const bridgeAt = (kind: GlassesKind, k: number): [number, number] => [(k * 2 - 1) * (CENTER - FRAMES[kind].w), 0.12 + 0.1 * Math.sin(k * Math.PI)];
/** prohnutí obruby dozadu ke spánkům */
const bow = (x: number): number => 0.12 * Math.max(0, Math.abs(x) - 0.3) ** 2;
/** mezera mezi obrubou a kůží, i pro úsměv a zvednuté obočí */
const GAP = 0.05;

export type GlassesFace = Partial<Record<'nose' | 'noseWidth' | 'noseLength' | 'cheeks', number>>;
interface Skin { position: Points; normal?: Points; index: { count: number; getX(i: number): number } | null }
/** trojúhelníky kůže kolem levého oka a kořene nosu; pro každé tělo se vyberou jednou */
const faces = new WeakMap<Points, number[]>();
function faceTriangles(p: Points, index: NonNullable<Skin['index']>, eye: readonly number[]): number[] {
  let list = faces.get(p);
  if (list) return list;
  const u = Math.abs(eye[0]);
  faces.set(p, (list = []));
  for (let i = 0; i < index.count; i += 3) {
    const k = index.getX(i), x = p.getX(k) / u, y = (p.getY(k) - eye[1]) / u;
    if (y < 1.1 && y > -1.6 && x > -0.8 && x < 2.4 && p.getZ(k) > eye[2] - 0.5 * u) list.push(i);
  }
  return list;
}
/** Jak daleko před oko musí obruba, aby ji nikde nepřekryla kůže s posunutými rysy (stejné výpočty jako `skinMaterial`); v násobcích poloviční rozteče očí. */
export function frameDepth(kind: GlassesKind, skin: Skin, eye: readonly number[], face: GlassesFace = {}): number {
  return atOnce(depthSteps(kind, skin, eye, face));
}
function* depthSteps(kind: GlassesKind, skin: Skin, eye: readonly number[], face: GlassesFace): Generator<void, number> {
  const { position: p, normal, index } = skin, u = Math.abs(eye[0]), { nose = 0, noseWidth = 0, noseLength = 0, cheeks = 0 } = face, f = FRAMES[kind];
  if (!index) return 0;
  const moved = new Map<number, [number, number, number]>();
  const at = (i: number) => {
    let q = moved.get(i);
    if (q) return q;
    let x = p.getX(i) / u, y = (p.getY(i) - eye[1]) / u, z = (p.getZ(i) - eye[2]) / u;
    const tip = smoothstep(0.75, 0.15, Math.abs(x)) * smoothstep(-0.2, -1.1, y) * smoothstep(-1.95, -1.5, y) * smoothstep(0.2, 0.8, z);
    const puff = cheeks * (cheeks > 0 ? 0.15 : 0.12) * Math.exp(-(((Math.abs(x) - 1.75) / 0.75) ** 2) - ((y + 1.9) / 0.8) ** 2) * smoothstep(-3, -1.6, z), low = y;
    if (normal && puff) { x += normal.getX(i) * puff; y += normal.getY(i) * puff; z += normal.getZ(i) * puff; }
    x *= 1 + 0.24 * noseWidth * tip * smoothstep(-0.7, -1.2, low);
    y -= (noseLength > 0 ? 0.2 : 0.13) * noseLength * tip * smoothstep(-0.5, -1.3, low);
    z += 0.27 * nose * tip;
    moved.set(i, (q = [x, y, z]));
    return q;
  };
  // body obruby po celé tloušťce a nosník; hlava je souměrná, stačí levá očnice
  const need: [number, number, number][] = [];
  for (let k = 0; k < 48; k++) for (const r of [1 - f.t / f.w, 1, 1 + f.t / f.w]) { const [x, y] = rimAt(kind, k / 48 * Math.PI * 2, r); need.push([x, y, bow(x) + f.t * 0.8]); }
  for (let k = 0; k <= 8; k++) { const [x, y] = bridgeAt(kind, k / 8); need.push([x, y, f.t * 0.9 - 0.06 * Math.sin(k / 8 * Math.PI)]); }
  let depth = 0, done = 0;
  for (const i of faceTriangles(p, index, eye)) {
    if (++done % 128 === 0) yield;
    const a = at(index.getX(i)), b = at(index.getX(i + 1)), c = at(index.getX(i + 2)), d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(d) < 1e-9) continue;
    const x0 = Math.min(a[0], b[0], c[0]) - 1e-3, x1 = Math.max(a[0], b[0], c[0]) + 1e-3, y0 = Math.min(a[1], b[1], c[1]) - 1e-3, y1 = Math.max(a[1], b[1], c[1]) + 1e-3;
    if (Math.max(a[2], b[2], c[2]) + 0.35 < depth) continue;
    for (const [x, y, add] of need) {
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      const v = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d, w = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d;
      if (v > -1e-3 && w > -1e-3 && v + w < 1.001) depth = Math.max(depth, v * a[2] + w * b[2] + (1 - v - w) * c[2] + add);
    }
  }
  return depth;
}

interface Points { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number }
/** kde stranice dosedne na ucho: za okem v násobcích poloviční rozteče očí */
const EAR = 2.3;
/**
 * Kudy vede stranice, aby nikde nezajela do spánku: šířka `x0 + slope × vzdálenost za okem` a výška horního okraje ucha nad okem
 * v násobcích poloviční rozteče očí.
 */
export function templeLine(skin: Points, eye: readonly number[]): { x0: number; slope: number; ear: number } {
  const u = Math.abs(eye[0]), wide: number[] = new Array(8).fill(0), STEP = 0.3;
  let ear = -1;
  for (let i = 0; i < skin.count; i++) {
    const x = Math.abs(skin.getX(i)) / u, y = (skin.getY(i) - eye[1]) / u, back = (eye[2] - skin.getZ(i)) / u;
    if (Math.abs(y - 0.1) < 0.35) for (let k = 0; k < wide.length; k++) if (Math.abs(back - k * STEP) < 0.2) wide[k] = Math.max(wide[k], x);
    if (back > 2.2 && back < 3.2 && x > 2.68 && y < 1) ear = Math.max(ear, y);
  }
  // u ucha se šířka bere ještě před boltcem
  const end = Math.min(wide[7], wide[6] + 0.1) + 0.08, last = 7 * STEP;
  let x0 = 0;
  for (let k = 0; k < 7; k++) { const p = k * STEP / last; x0 = Math.max(x0, (wide[k] + 0.07 - end * p) / (1 - p)); }
  return { x0, slope: (end - x0) / last, ear };
}

/** brýle před tváří s osobními rysy (`FaceShape`); tvary se sdílejí po krocích vzdálenosti od oka */
export function glassesMesh(kind: GlassesKind, body: UltraBodyData, face: GlassesFace = {}): THREE.Mesh {
  const m = new THREE.Mesh(atOnce(glassesSteps(kind, body, face)), trimMaterial(kind === 'sun' ? 0.12 : 0.35));
  m.name = 'ultra-glasses'; m.receiveShadow = true;
  return m;
}
/** tvar brýlí do společné mezipaměti po krocích */
export function* glassesSteps(kind: GlassesKind, body: UltraBodyData, face: GlassesFace = {}): Generator<void, THREE.BufferGeometry> {
  const eye = body.bones[ultraBone('L_EYE')], skin = body.parts.get('skin')!.geometry;
  // výrazný nos a plné tváře posunou obrubu nejvýš o 2 mm: stačí je brát celé, výpočet pak proběhne pro každé tělo jen párkrát
  const full = (v = 0) => (v > 0 ? 1 : 0), big = { nose: full(face.nose), noseWidth: full(face.noseWidth), noseLength: full(face.noseLength), cheeks: full(face.cheeks) }, who = `${kind}:${eye.join()}:${Object.values(big).join('')}`;
  let step = steps.get(who);
  if (step === undefined) steps.set(who, (step = Math.ceil(((yield* depthSteps(kind, { position: skin.getAttribute('position'), normal: skin.getAttribute('normal'), index: skin.index }, eye, big)) + GAP) / 0.03)));
  const key = `${kind}:${step}:${eye.join()}`;
  let g = cache.get(key);
  if (!g) {
    const f = FRAMES[kind], u = Math.abs(eye[0]);
    const s = new Sheet().metal(f.metal), y0 = eye[1] - 0.08 * u, t = f.t * u, at = templeLine(skin.getAttribute('position'), eye), front = eye[2] + step * 0.03 * u;
    /** trubka podél čáry */
    const tube = (n: number, at: (k: number) => THREE.Vector3, r: number, flat = 1) => {
      const a = new THREE.Vector3(), d = new THREE.Vector3(), q = new THREE.Vector3(), up = new THREE.Vector3();
      s.grid(6, n, f.color, (v, k) => {
        a.copy(at(k)); d.copy(at(Math.min(1, k + 0.02))).sub(at(Math.max(0, k - 0.02))).normalize();
        up.set(0, 0, 1); if (Math.abs(d.z) > 0.8) up.set(0, 1, 0);
        q.crossVectors(d, up).normalize(); up.crossVectors(q, d);
        a.addScaledVector(q, Math.cos(v * Math.PI * 2) * r).addScaledVector(up, Math.sin(v * Math.PI * 2) * r * flat);
        return [a.x, a.y, a.z];
      });
    };
    const bend = (x: number) => front - bow(x / u) * u;
    for (const m of [1, -1]) {
      const cx = m * u * CENTER;
      tube(28, (k) => {
        const [x, y] = rimAt(kind, k * Math.PI * 2);
        return new THREE.Vector3(m * x * u, eye[1] + y * u, bend(x * u));
      }, t, 0.8);
      // tmavé sklo slunečních brýlí
      if (kind === 'sun') s.grid(24, 4, '#08090b', (q, v) => {
        const [x, y] = rimAt(kind, m * q * Math.PI * 2, v);
        return [m * x * u, eye[1] + y * u, bend(x * u) + 0.05 * u * (1 - v * v)];
      });
      // stranice: od obruby stranou k pantu, rovně podél hlavy na ucho a za ním dolů
      const rim = cx + m * f.w * u, side = (back: number) => m * (at.x0 + at.slope * back) * u, hinge = (eye[2] - bend(rim)) / u + 0.12, high = Math.max(0.05, at.ear);
      const line = [new THREE.Vector3(rim, y0 + 0.13 * u, bend(rim)), new THREE.Vector3(side(hinge), y0 + 0.13 * u, eye[2] - hinge * u), new THREE.Vector3(side(1), eye[1] + (0.05 + (high - 0.05) * 0.5) * u, eye[2] - u),
        new THREE.Vector3(side(EAR), eye[1] + high * u, eye[2] - EAR * u), new THREE.Vector3(side(EAR), eye[1] + (high - 0.05) * u, eye[2] - 3.1 * u), new THREE.Vector3(side(EAR) - m * 0.12 * u, eye[1] + (high - 0.75) * u, eye[2] - 3.6 * u)];
      tube(15, (k) => { const i = Math.min(line.length - 2, Math.floor(k * (line.length - 1))); return new THREE.Vector3().lerpVectors(line[i], line[i + 1], k * (line.length - 1) - i); }, t * 0.75);
    }
    tube(6, (k) => { const [x, y] = bridgeAt(kind, k); return new THREE.Vector3(x * u, eye[1] + y * u, front + 0.06 * u * Math.sin(k * Math.PI)); }, t * 0.9);
    g = s.build(body.bones[BONE.HEAD]);
    g.userData.shared = true;
    cache.set(key, g);
  }
  return g;
}
