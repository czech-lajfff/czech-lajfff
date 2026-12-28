// Stín podrobné postavy v davu jedním voláním: díly, které stín vrhají, se zjednoduší na centimetrovou síť a spojí do jedné
// na společné kostře. V obraze se síť nekreslí, stojí jen ve stínových mapách. Od `SHADE_FAR` vrhá stín místo podrobné
// postavy jednoduchá z dávky chodců (`PeopleRenderer`), která volání nepřidá.
import * as THREE from 'three';
import { nearShadowOnly } from '../../render/nearShadow';
import { shadowDepth } from '../../world/colorBatch';
import { PART } from '../rig';
import { FRONT_SHIFT, frontUniforms, type WearCut } from './ultraMaterials';
import { geometryId } from './ultraMerge';

/** odkud stačí stín jednoduché postavy a odkud se zase vrátí podrobný (m) */
export const SHADE_FAR = 13, SHADE_NEAR = 12;
/** hrana buňky, ve které zůstane jeden vrchol (m); body leží dál na povrchu, obrys se posune o zlomek bodu stínové mapy */
const CELL = 0.012;

/** jeden díl stínu; pevný (`bone`) se veze s jednou kostí a `matrix` ho převádí do klidové pózy těla */
export interface ShadePart {
  geometry: THREE.BufferGeometry;
  /** do stínu patří jen odvrácené stěny, jako u materiálu s `FrontSide` */
  back: boolean;
  bone?: number; matrix?: THREE.Matrix4;
  /** svršek, který si vsedě vrhá stín sám (šos a sukně se kladou na stehna ve vlastním shaderu) */
  seat?: boolean;
  /** bunda nebo kabát, jehož předek se posune stejně jako v obraze (`FRONT_SHIFT`) */
  front?: boolean;
}

interface Simple { position: Float32Array; bones: Uint8Array | null; weights: Uint8Array | null; /** normála a druh látky: 1 předek, 2 vnitřní díl, 3 klopa */ front: Int8Array | null; index: Uint16Array | Uint32Array}
const simple = [new WeakMap<THREE.BufferGeometry, Simple>(), new WeakMap<THREE.BufferGeometry, Simple>()];
let cached = 0;
/** vrcholy zjednodušeného dílu: varianty lišící se jen vynechanými trojúhelníky je mají společné */
interface Verts extends Omit<Simple, 'index'> { to: Uint32Array; from: readonly unknown[] }
const shared = [new WeakMap<object, Verts>(), new WeakMap<object, Verts>()];

/** V každé buňce mřížky nechá jeden vrchol a zahodí trojúhelníky bez plochy. Vrcholy různých kostí se nespojují, nohy by se slepily. */
export function simplify(g: THREE.BufferGeometry, front = false, cell = CELL): Simple {
  const known = simple[+front].get(g);
  if (known) return known;
  const p = g.getAttribute('position'), si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight'), src = g.getIndex();
  const meta = g.getAttribute('aMeta'), normal = g.getAttribute('normal');
  // klopa a předek se posouvají různě, jeden vrchol mít nesmějí
  const kind = (i: number) => { const part = Math.round(meta.getX(i)); return part === PART.TOP ? 1 : part === PART.DETAIL ? (meta.getW(i) > 0.5 ? 3 : 2) : 0; };
  const from = [si, sw, meta, normal, cell];
  let verts = shared[+front].get(p);
  if (!verts || verts.from.some((x, i) => x !== from[i])) {
    const to = new Uint32Array(p.count), keep: number[] = [], seen = new Map<number, number>();
    for (let i = 0; i < p.count; i++) {
      let bone = 0, most = -1;
      if (si) for (let c = 0; c < 4; c++) { const w = sw.getComponent(i, c); if (w > most) { most = w; bone = si.getComponent(i, c); } }
      // ±3 m po 12 mm = 9 bitů na osu
      const at = (v: number) => (Math.floor(v / cell) + 256) & 511;
      const key = (((front ? kind(i) * 256 : 0) + bone) * 512 + at(p.getX(i))) * 512 * 512 + at(p.getY(i)) * 512 + at(p.getZ(i));
      let n = seen.get(key);
      if (n === undefined) { seen.set(key, n = keep.length); keep.push(i); }
      to[i] = n;
    }
    const position = new Float32Array(keep.length * 3), bones = si ? new Uint8Array(keep.length * 4) : null, weights = si ? new Uint8Array(keep.length * 4) : null, cut = front ? new Int8Array(keep.length * 4) : null;
    keep.forEach((v, i) => {
      position[i * 3] = p.getX(v); position[i * 3 + 1] = p.getY(v); position[i * 3 + 2] = p.getZ(v);
      if (bones) for (let c = 0; c < 4; c++) { bones[i * 4 + c] = si.getComponent(v, c); weights![i * 4 + c] = Math.round(sw.getComponent(v, c) * 255); }
      if (cut) { for (let c = 0; c < 3; c++) cut[i * 4 + c] = Math.round(normal.getComponent(v, c) * 127); cut[i * 4 + 3] = kind(v); }
    });
    shared[+front].set(p, verts = { position, bones, weights, front: cut, to, from });
    cached += position.byteLength + to.byteLength + keep.length * ((si ? 8 : 0) + (front ? 4 : 0));
  }
  const { to, position, bones, weights } = verts;
  const index: number[] = [], count = src ? src.count : p.count;
  for (let i = 0; i < count; i += 3) {
    const a = to[src ? src.getX(i) : i], b = to[src ? src.getX(i + 1) : i + 1], c = to[src ? src.getX(i + 2) : i + 2];
    if (a !== b && b !== c && a !== c) index.push(a, b, c);
  }
  const out = { position, bones, weights, front: verts.front, index: position.length > 65535 * 3 ? Uint32Array.from(index) : Uint16Array.from(index) };
  simple[+front].set(g, out);
  cached += out.index.byteLength;
  return out;
}

/** po nahrání na GPU už data v paměti nikdo nečte */
function drop(this: THREE.BufferAttribute): void { this.array = new (this.array.constructor as Uint8ArrayConstructor)(0); }

/** spojí díly; svršky `seat` jsou na konci indexu a `userData.free` říká, kde začínají */
export function joinShade(parts: readonly ShadePart[]): THREE.BufferGeometry {
  const list = [...parts].sort((a, b) => +!!a.seat - +!!b.seat).map((part) => ({ part, s: simplify(part.geometry, part.front) }));
  const total = list.reduce((n, { s }) => n + s.position.length / 3, 0), corners = list.reduce((n, { s }) => n + s.index.length, 0);
  const position = new Float32Array(total * 3), bones = new Uint8Array(total * 4), weights = new Uint8Array(total * 4), back = new Uint8Array(total), front = new Int8Array(total * 4);
  const index = total > 65535 ? new Uint32Array(corners) : new Uint16Array(corners), v = new THREE.Vector3();
  let base = 0, at = 0, free = 0;
  for (const { part, s } of list) {
    const n = s.position.length / 3;
    position.set(s.position, base * 3);
    if (part.matrix) for (let i = base; i < base + n; i++) v.fromArray(position, i * 3).applyMatrix4(part.matrix).toArray(position, i * 3);
    if (s.bones && part.bone === undefined) { bones.set(s.bones, base * 4); weights.set(s.weights!, base * 4); }
    else for (let i = base; i < base + n; i++) { bones[i * 4] = part.bone ?? 0; weights[i * 4] = 255; }
    if (s.front) front.set(s.front, base * 4);
    if (part.back) back.fill(1, base, base + n);
    for (let i = 0; i < s.index.length; i++) index[at + i] = s.index[i] + base;
    base += n; at += s.index.length;
    if (!part.seat) free = at;
  }
  const g = new THREE.BufferGeometry();
  const put = (name: string, a: THREE.BufferAttribute) => g.setAttribute(name, a.onUpload(drop));
  put('position', new THREE.BufferAttribute(position, 3)); put('skinIndex', new THREE.BufferAttribute(bones, 4));
  put('skinWeight', new THREE.BufferAttribute(weights, 4, true)); put('aBack', new THREE.BufferAttribute(back, 1)); put('aFront', new THREE.BufferAttribute(front, 4));
  g.setIndex(new THREE.BufferAttribute(index, 1).onUpload(drop));
  g.userData.free = free; g.userData.shared = true; g.userData.bytes = total * 25 + index.byteLength;
  return g;
}

const joined = new Map<string, { geometry: THREE.BufferGeometry; users: number }>();
const keyOf = (parts: readonly ShadePart[]) => parts.map((p) => `${geometryId(p.geometry)}/${+p.back}/${p.bone ?? ''}/${+!!p.seat}${+!!p.front}/${p.matrix ? p.matrix.elements.map((v) => v.toFixed(4)).join(' ') : ''}`).join();

/** Stínový materiál společné sítě. Bez bundy a kabátu je pro všechny jeden, se střihem má postava vlastní uniformy; program je stejný. */
function shadeDepth(front?: WearCut): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), uniforms = frontUniforms(front);
  m.name = 'ultra-shade';
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>${FRONT_SHIFT}\nattribute float aBack;\nattribute vec4 aFront;\nvarying float vBack;`).replace('#include <begin_vertex>', `#include <begin_vertex>
  vBack = aBack;
  if (aFront.w > 0.5) { vec3 n = aFront.xyz / 127.0, turned = n; frontShift(position, n, aFront.w < 1.5 ? ${PART.TOP}.0 : ${PART.DETAIL}.0, aFront.w > 2.5 ? 1.0 : 0.0, transformed, turned); }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vBack;').replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  if (vBack > 0.5 && gl_FrontFacing) discard;');
  };
  m.customProgramCacheKey = () => 'ultra-shade';
  return m;
}
const depth = shadeDepth();
/** v obraze se síť nekreslí; kdyby ji někdo přece poslal, nezapíše nic */
const nothing = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
depth.userData.shared = nothing.userData.shared = true;

/** kolik různých stínových sítí je v paměti a kolik bajtů zabírají na kartě a jejich zjednodušené díly v paměti JS (měření) */
export const shadeMemory = () => ({ meshes: joined.size, gpu: [...joined.values()].reduce((n, j) => n + (j.geometry.userData.bytes as number), 0), cache: cached });

/** společná stínová síť postavy; `seated` = svršek teď vrhá stín sám */
export class ShadeMesh extends THREE.SkinnedMesh {
  seated = false;
  private readonly key: string;

  constructor(parts: readonly ShadePart[], skeleton: THREE.Skeleton, sphere: THREE.Sphere, aboard: { readonly value: boolean }, front?: WearCut) {
    const key = keyOf(parts);
    let own = joined.get(key);
    if (!own) joined.set(key, own = { geometry: joinShade(parts), users: 0 });
    own.users++;
    super(own.geometry, nothing);
    this.key = key;
    this.name = 'ultra-shade';
    this.bind(skeleton, new THREE.Matrix4());
    this.boundingSphere = sphere;
    this.customDepthMaterial = front ? shadeDepth(front) : depth;
    nearShadowOnly(this, aboard);
    // Stínový průchod se před dotazem na záběr vždy zeptá na `castShadow`, obraz nikdy: podle toho se síť v obraze vynechá.
    let casts = true, asked = false;
    const inside = this.intersectsFrustum;
    Object.defineProperty(this, 'castShadow', { configurable: true, enumerable: true, get: () => (asked = casts), set: (on: boolean) => { casts = on; } });
    this.intersectsFrustum = function (this: ShadeMesh, frustum) { const shadow = asked; asked = false; return shadow && inside.call(this, frustum); };
    // síť sdílí postavy ve stejném oblečení, rozsah se proto nastaví před každým kreslením
    this.onBeforeShadow = () => { this.geometry.setDrawRange(0, this.seated ? this.geometry.userData.free : Infinity); };
  }

  override dispose(): void {
    this.removeFromParent();
    if (this.customDepthMaterial !== depth) this.customDepthMaterial!.dispose();
    const own = joined.get(this.key);
    if (own && --own.users <= 0) { joined.delete(this.key); own.geometry.dispose(); }
  }
}

const HULL: ReadonlySet<unknown> = new Set([undefined, shadowDepth.skinned, shadowDepth.skinnedMorph]);
/** Může díl vrhat stín ve společné síti? Průhledné prameny vlasů a tílko s vlastním výřezem ne. */
export function shadePart(mesh: THREE.Mesh, bones: readonly THREE.Bone[], inverses: readonly THREE.Matrix4[], seats: ReadonlySet<unknown>, /** jméno dílu, kterému se posouvá předek */ front?: string): ShadePart | null {
  const material = mesh.material as THREE.Material, seat = seats.has(mesh.customDepthMaterial);
  if (!mesh.castShadow || material.alphaTest > 0 || !seat && !HULL.has(mesh.customDepthMaterial)) return null;
  const part: ShadePart = { geometry: mesh.geometry, back: material.side === THREE.FrontSide, ...(seat && { seat }), ...(front !== undefined && mesh.name === front && { front: true }) };
  if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) return part;
  const matrix = new THREE.Matrix4();
  let o: THREE.Object3D | null = mesh;
  for (; o && !(o as THREE.Bone).isBone; o = o.parent) { o.updateMatrix(); matrix.premultiply(o.matrix); }
  const bone = bones.indexOf(o as THREE.Bone);
  if (bone < 0) return null;
  return { ...part, bone, matrix: matrix.premultiply(inverses[bone].clone().invert()) };
}
