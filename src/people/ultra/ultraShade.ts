// Stín podrobné postavy v davu jedním voláním: díly, které stín vrhají, se zjednoduší na centimetrovou síť a spojí do jedné
// na společné kostře. V obraze se síť nekreslí, stojí jen ve stínových mapách. Od `SHADE_FAR` vrhá stín místo podrobné
// postavy jednoduchá z dávky chodců (`PeopleRenderer`), která volání nepřidá.
import * as THREE from 'three';
import { nearShadowOnly } from '../../render/nearShadow';
import { shadowDepth } from '../../world/colorBatch';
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
}

interface Simple { position: Float32Array; bones: Uint8Array | null; weights: Uint8Array | null; index: Uint32Array }
const simple = new WeakMap<THREE.BufferGeometry, Simple>();
let cached = 0;

/** V každé buňce mřížky nechá jeden vrchol a zahodí trojúhelníky bez plochy. Vrcholy různých kostí se nespojují, nohy by se slepily. */
export function simplify(g: THREE.BufferGeometry, cell = CELL): Simple {
  const known = simple.get(g);
  if (known) return known;
  const p = g.getAttribute('position'), si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight'), src = g.getIndex();
  const to = new Uint32Array(p.count), keep: number[] = [], seen = new Map<number, number>();
  for (let i = 0; i < p.count; i++) {
    let bone = 0, most = -1;
    if (si) for (let c = 0; c < 4; c++) { const w = sw.getComponent(i, c); if (w > most) { most = w; bone = si.getComponent(i, c); } }
    // ±3 m po 12 mm = 9 bitů na osu
    const at = (v: number) => (Math.floor(v / cell) + 256) & 511;
    const key = ((bone * 512 + at(p.getX(i))) * 512 + at(p.getY(i))) * 512 + at(p.getZ(i));
    let n = seen.get(key);
    if (n === undefined) { seen.set(key, n = keep.length); keep.push(i); }
    to[i] = n;
  }
  const index: number[] = [], count = src ? src.count : p.count;
  for (let i = 0; i < count; i += 3) {
    const a = to[src ? src.getX(i) : i], b = to[src ? src.getX(i + 1) : i + 1], c = to[src ? src.getX(i + 2) : i + 2];
    if (a !== b && b !== c && a !== c) index.push(a, b, c);
  }
  const position = new Float32Array(keep.length * 3), bones = si ? new Uint8Array(keep.length * 4) : null, weights = si ? new Uint8Array(keep.length * 4) : null;
  keep.forEach((v, i) => {
    position[i * 3] = p.getX(v); position[i * 3 + 1] = p.getY(v); position[i * 3 + 2] = p.getZ(v);
    if (bones) for (let c = 0; c < 4; c++) { bones[i * 4 + c] = si.getComponent(v, c); weights![i * 4 + c] = Math.round(sw.getComponent(v, c) * 255); }
  });
  const out = { position, bones, weights, index: Uint32Array.from(index) };
  simple.set(g, out);
  cached += position.byteLength + out.index.byteLength + keep.length * (si ? 8 : 0);
  return out;
}

/** po nahrání na GPU už data v paměti nikdo nečte */
function drop(this: THREE.BufferAttribute): void { this.array = new (this.array.constructor as Uint8ArrayConstructor)(0); }

/** spojí díly; svršky `seat` jsou na konci indexu a `userData.free` říká, kde začínají */
export function joinShade(parts: readonly ShadePart[]): THREE.BufferGeometry {
  const list = [...parts].sort((a, b) => +!!a.seat - +!!b.seat).map((part) => ({ part, s: simplify(part.geometry) }));
  const total = list.reduce((n, { s }) => n + s.position.length / 3, 0), corners = list.reduce((n, { s }) => n + s.index.length, 0);
  const position = new Float32Array(total * 3), bones = new Uint8Array(total * 4), weights = new Uint8Array(total * 4), back = new Uint8Array(total);
  const index = total > 65535 ? new Uint32Array(corners) : new Uint16Array(corners), v = new THREE.Vector3();
  let base = 0, at = 0, free = 0;
  for (const { part, s } of list) {
    const n = s.position.length / 3;
    position.set(s.position, base * 3);
    if (part.matrix) for (let i = base; i < base + n; i++) v.fromArray(position, i * 3).applyMatrix4(part.matrix).toArray(position, i * 3);
    if (s.bones && part.bone === undefined) { bones.set(s.bones, base * 4); weights.set(s.weights!, base * 4); }
    else for (let i = base; i < base + n; i++) { bones[i * 4] = part.bone ?? 0; weights[i * 4] = 255; }
    if (part.back) back.fill(1, base, base + n);
    for (let i = 0; i < s.index.length; i++) index[at + i] = s.index[i] + base;
    base += n; at += s.index.length;
    if (!part.seat) free = at;
  }
  const g = new THREE.BufferGeometry();
  const put = (name: string, a: THREE.BufferAttribute) => g.setAttribute(name, a.onUpload(drop));
  put('position', new THREE.BufferAttribute(position, 3)); put('skinIndex', new THREE.BufferAttribute(bones, 4));
  put('skinWeight', new THREE.BufferAttribute(weights, 4, true)); put('aBack', new THREE.BufferAttribute(back, 1));
  g.setIndex(new THREE.BufferAttribute(index, 1).onUpload(drop));
  g.userData.free = free; g.userData.shared = true; g.userData.bytes = total * 21 + index.byteLength;
  return g;
}

const joined = new Map<string, { geometry: THREE.BufferGeometry; users: number }>();
const keyOf = (parts: readonly ShadePart[]) => parts.map((p) => `${geometryId(p.geometry)}/${+p.back}/${p.bone ?? ''}/${+!!p.seat}/${p.matrix ? p.matrix.elements.map((v) => v.toFixed(4)).join(' ') : ''}`).join();

const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
depth.name = 'ultra-shade';
depth.onBeforeCompile = (sh) => {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aBack;\nvarying float vBack;').replace('#include <begin_vertex>', '#include <begin_vertex>\n  vBack = aBack;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vBack;').replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  if (vBack > 0.5 && gl_FrontFacing) discard;');
};
depth.customProgramCacheKey = () => 'ultra-shade';
/** v obraze se síť nekreslí; kdyby ji někdo přece poslal, nezapíše nic */
const nothing = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
depth.userData.shared = nothing.userData.shared = true;

/** kolik různých stínových sítí je v paměti a kolik bajtů zabírají na kartě a jejich zjednodušené díly v paměti JS (měření) */
export const shadeMemory = () => ({ meshes: joined.size, gpu: [...joined.values()].reduce((n, j) => n + (j.geometry.userData.bytes as number), 0), cache: cached });

/** společná stínová síť postavy; `seated` = svršek teď vrhá stín sám */
export class ShadeMesh extends THREE.SkinnedMesh {
  seated = false;
  private readonly key: string;

  constructor(parts: readonly ShadePart[], skeleton: THREE.Skeleton, sphere: THREE.Sphere, aboard: { readonly value: boolean }) {
    const key = keyOf(parts);
    let own = joined.get(key);
    if (!own) joined.set(key, own = { geometry: joinShade(parts), users: 0 });
    own.users++;
    super(own.geometry, nothing);
    this.key = key;
    this.name = 'ultra-shade';
    this.bind(skeleton, new THREE.Matrix4());
    this.boundingSphere = sphere;
    this.customDepthMaterial = depth;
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
    const own = joined.get(this.key);
    if (own && --own.users <= 0) { joined.delete(this.key); own.geometry.dispose(); }
  }
}

const HULL: ReadonlySet<unknown> = new Set([undefined, shadowDepth.skinned, shadowDepth.skinnedMorph]);
/** Může díl vrhat stín ve společné síti? Průhledné prameny vlasů a tílko s vlastním výřezem ne. */
export function shadePart(mesh: THREE.Mesh, bones: readonly THREE.Bone[], inverses: readonly THREE.Matrix4[], seats: ReadonlySet<unknown>): ShadePart | null {
  const material = mesh.material as THREE.Material, seat = seats.has(mesh.customDepthMaterial);
  if (!mesh.castShadow || material.alphaTest > 0 || !seat && !HULL.has(mesh.customDepthMaterial)) return null;
  const part: ShadePart = { geometry: mesh.geometry, back: material.side === THREE.FrontSide, ...(seat && { seat }) };
  if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) return part;
  const matrix = new THREE.Matrix4();
  let o: THREE.Object3D | null = mesh;
  for (; o && !(o as THREE.Bone).isBone; o = o.parent) { o.updateMatrix(); matrix.premultiply(o.matrix); }
  const bone = bones.indexOf(o as THREE.Bone);
  if (bone < 0) return null;
  return { ...part, bone, matrix: matrix.premultiply(inverses[bone].clone().invert()) };
}
