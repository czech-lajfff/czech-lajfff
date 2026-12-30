// Podrobní psi v Ultra: nejbližší pejskaři mají psa se spojitým tělem, slupkami srsti, obojkem a prověšeným vodítkem.
// Póza je táž jako u jednoduchého psa (`dogPose.ts`), takže se při přiblížení nezmění krok, velikost ani barva.
import * as THREE from 'three';
import { applyLampLight } from '../world/lampLight';
import { fetchIdleBytes } from '../data/idleFetch';
import { shadowDepth } from '../world/colorBatch';
import { nearShadowOnly } from '../render/nearShadow';
import type { DogCoat } from './dogCoats';
import type { DogPose } from './dogPose';
import { DOG_BONES, type DogType } from './dogRig';
import { DOG_PART, parseDogs, type DogData } from './ultraDogData';

/** kolik podrobných psů najednou, odkud a dokud (m); přes `fade` s se obě podoby prolnou */
export const ULTRA_DOGS = { max: 6, enter: 15, leave: 17.5, fade: 0.25 } as const;
/** výběr nejbližších; kdo už podrobný je, vydrží do `leave` a má náskok, aby se dva stejně vzdálení psi nestřídali */
export function selectDogs<T>(all: readonly { key: T; dist: number }[], has: (key: T) => boolean): T[] {
  return all.filter((d) => d.dist < (has(d.key) ? ULTRA_DOGS.leave : ULTRA_DOGS.enter)).map((d) => ({ key: d.key, d: d.dist - (has(d.key) ? 1.5 : 0) })).sort((a, b) => a.d - b.d).slice(0, ULTRA_DOGS.max).map((d) => d.key);
}

const VERTEX = `
attribute vec4 aLook;
attribute vec3 aFlow;
attribute float aShell;
varying vec4 vLook;
varying vec3 vRest, vFlow;
varying float vShell;`;
const FRAGMENT = `
varying vec4 vLook;
varying vec3 vRest, vFlow;
varying float vShell;
uniform vec3 uCoat, uDark, uLight;
uniform float uFade;
float dogHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float dogNoise(vec3 p) {
  vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); i += 200.0;
  return mix(mix(mix(dogHash(i), dogHash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(dogHash(i + vec3(0.0, 1.0, 0.0)), dogHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(dogHash(i + vec3(0.0, 0.0, 1.0)), dogHash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(dogHash(i + vec3(0.0, 1.0, 1.0)), dogHash(i + vec3(1.0)), f.x), f.y), f.z);
}
// šum protažený po směru srsti: průměr několika vzorků podél pramene
float dogStrand(vec3 p, vec3 along) { return clamp((dogNoise(p) + dogNoise(p + along) + dogNoise(p + along * 2.0) + dogNoise(p + along * 3.0)) * 0.25 * 1.9 - 0.45, 0.0, 1.0); }`;
export function furMaterial(coat: { base: THREE.Color; dark: THREE.Color; light: THREE.Color }, fade: THREE.IUniform<number>): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.92 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uCoat: { value: coat.base }, uDark: { value: coat.dark }, uLight: { value: coat.light }, uFade: fade });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + VERTEX).replace('#include <begin_vertex>', `#include <begin_vertex>
  vLook = aLook; vRest = position; vFlow = aFlow; vShell = aShell;
  // slupka srsti: kousek od kůže a přičísnutá po směru růstu
  if (aShell < 1.5) transformed += (normal * 0.5 + aFlow * 0.8) * aLook.x * 0.0255 * aShell;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + FRAGMENT)
      .replace('#include <color_fragment>', `#include <color_fragment>
  // derivace vždy mimo podmínky
  float px = length(fwidth(vRest)), len = vLook.x * 0.0255;
  vec3 along = normalize(vFlow + 1e-4);
  float hair = mix(0.5, dogStrand(vRest * 420.0, along * 1.1), clamp(1.6 - px * 420.0, 0.0, 1.0));
  float tuft = mix(0.5, dogStrand(vRest * 120.0, along * 1.2), clamp(1.6 - px * 120.0, 0.0, 1.0));
  float strand = mix(hair, tuft, clamp(len * 45.0, 0.15, 0.6)), whole = step(1.5, vShell);
  if (uFade < 1.0 && fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) >= uFade) discard;
  if (whole < 0.5 && vShell > 0.25 && strand < 0.3 + 0.3 * vShell) discard;
  vec3 coat = mix(uCoat, uDark, smoothstep(0.36, 0.64, vLook.z + (tuft - 0.5) * 0.45 + (hair - 0.5) * 0.15));
  coat = mix(coat, uLight, smoothstep(0.25, 0.75, vLook.w + (tuft - 0.5) * 0.4) * 0.9);
  // kořeny jsou ve stínu, konečky světlejší
  coat *= (0.74 + 0.5 * strand) * mix(0.84, 1.08, max(vShell, 1.0 - clamp(len * 160.0, 0.0, 1.0))) * mix(0.45, 1.0, vLook.y);
  vec3 part = vShell < ${DOG_PART.EYE}.5 ? vec3(0.012, 0.006, 0.004) : vShell < ${DOG_PART.NOSE}.5 ? vec3(0.011, 0.009, 0.009) : vShell < ${DOG_PART.COLLAR}.5 ? vec3(0.175, 0.045, 0.027) : vec3(0.5);
  diffuseColor.rgb = mix(coat, part, whole);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = whole < 0.5 ? 0.92 : vShell < ${DOG_PART.EYE}.5 ? 0.12 : vShell < ${DOG_PART.NOSE}.5 ? 0.42 : vShell < ${DOG_PART.COLLAR}.5 ? 0.7 : 0.3;`);
  };
  m.customProgramCacheKey = () => 'ultra-dog';
  applyLampLight(m, 'object');
  return m;
}

const SPHERE = new THREE.Sphere(new THREE.Vector3(0, 0.35, 0), 0.95);
/** jeden podrobný pes na vlastní kostře; kosti leží vedle sebe, pózu má hotovou `DogPose` */
class Dog {
  readonly mesh: THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  readonly fade = { value: 0 };
  wanted = true;
  private bones = DOG_BONES.map(() => new THREE.Bone());
  constructor(data: DogData, coat: DogCoat) {
    this.mesh = new THREE.SkinnedMesh(data.geometry, furMaterial({ base: new THREE.Color(coat.base), dark: new THREE.Color(coat.dark), light: new THREE.Color(coat.light) }, this.fade));
    this.mesh.name = 'ultra-dog'; this.mesh.add(...this.bones); this.mesh.boundingSphere = SPHERE.clone();
    this.mesh.bind(new THREE.Skeleton(this.bones, data.form.bones.map((b) => new THREE.Matrix4().makeTranslation(-b[0], -b[1], -b[2]))), new THREE.Matrix4());
    this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.customDepthMaterial = shadowDepth.skinned; nearShadowOnly(this.mesh);
  }
  pose(x: number, y: number, z: number, h: number, p: DogPose): void {
    this.mesh.position.set(x, y, z); this.mesh.rotation.y = h;
    this.bones.forEach((b, i) => { b.position.fromArray(p.at, i * 3); b.rotation.set(p.pitch[i], p.yaw[i], 0, 'YXZ'); });
    // stín jen u psa, který je vidět celý; jinak ho kreslí jednoduchý
    this.mesh.castShadow = this.fade.value > 0.5;
  }
  dispose(): void { this.mesh.removeFromParent(); this.mesh.material.dispose(); this.mesh.skeleton.dispose(); }
}

const SEG = 20, SIDES = 5, LEASHES = 8;
/** všechna vodítka podrobných psů v jedné síti */
class Leashes {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private pos = new THREE.BufferAttribute(new Float32Array(LEASHES * (SEG + 1) * SIDES * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private nor = new THREE.BufferAttribute(new Float32Array(LEASHES * (SEG + 1) * SIDES * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private n = 0;
  constructor() {
    const g = new THREE.BufferGeometry().setAttribute('position', this.pos).setAttribute('normal', this.nor), ix: number[] = [];
    for (let l = 0; l < LEASHES; l++) for (let i = 0; i < SEG; i++) for (let s = 0; s < SIDES; s++) {
      const a = (l * (SEG + 1) + i) * SIDES, b = a + SIDES, t = (s + 1) % SIDES; ix.push(a + s, b + s, a + t, a + t, b + s, b + t);
    }
    g.setIndex(ix);
    const m = new THREE.MeshStandardMaterial({ color: 0x743c2e, roughness: 0.75 }); applyLampLight(m, 'object');
    this.mesh = new THREE.Mesh(g, m); this.mesh.name = 'ultra-leash'; this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.customDepthMaterial = shadowDepth.mesh; this.mesh.visible = false;
  }
  begin(): void { this.n = 0; }
  add(a: THREE.Vector3, b: THREE.Vector3, sag: number): void {
    if (this.n >= LEASHES) return;
    const dx = b.x - a.x, dz = b.z - a.z, flat = Math.hypot(dx, dz) || 1, sx = dz / flat, sz = -dx / flat, r = 0.0055;
    let o = this.n++ * (SEG + 1) * SIDES;
    for (let i = 0; i <= SEG; i++) {
      const t = i / SEG, dy = (b.y - a.y) - 4 * sag * (1 - 2 * t), l = Math.hypot(flat, dy), uy = flat / l, uf = -dy / l;
      for (let s = 0; s < SIDES; s++, o++) {
        const c = Math.cos(s / SIDES * Math.PI * 2), n = Math.sin(s / SIDES * Math.PI * 2), nx = c * sx + n * uf * dx / flat, ny = n * uy, nz = c * sz + n * uf * dz / flat;
        this.nor.setXYZ(o, nx, ny, nz); this.pos.setXYZ(o, a.x + dx * t + nx * r, a.y + (b.y - a.y) * t - 4 * sag * t * (1 - t) + ny * r, a.z + dz * t + nz * r);
      }
    }
  }
  finish(): void {
    this.mesh.visible = this.n > 0; this.mesh.geometry.setDrawRange(0, this.n * SEG * SIDES * 6);
    if (this.n) for (const a of [this.pos, this.nor]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * (SEG + 1) * SIDES * 3); a.needsUpdate = true; }
  }
}

export interface NearDog { key: object; type: DogType; coat: DogCoat; dist: number }
export class UltraDogs {
  readonly group = new THREE.Group();
  readonly leashes = new Leashes();
  private dogs = new Map<object, Dog>();
  private constructor(private data: Record<DogType, DogData>) { this.group.name = 'dogs-ultra'; this.group.add(this.leashes.mesh); }
  static async load(): Promise<UltraDogs> {
    const res = await fetchIdleBytes(`${import.meta.env.BASE_URL}people-ultra/dogs.bin`, { idleMs: 15_000, label: 'dogs.bin' });
    if (!res.ok || !res.bytes) throw new Error(`dogs.bin ${res.status}`);
    return new UltraDogs(parseDogs(res.bytes));
  }
  /** přeloží shadery předem, aby první pes nezdržel snímek */
  warm(): THREE.Object3D { return new Dog(this.data.mutt, { base: 0xffffff, dark: 0, light: 0xffffff }).mesh; }
  get size(): number { return this.dogs.size; }
  /** kdo má být podrobný; volá se jednou za snímek před `pose` */
  choose(near: readonly NearDog[], dt: number): void {
    const want = new Set(selectDogs(near.map((d) => ({ key: d.key, dist: d.dist })), (k) => this.dogs.get(k)?.wanted ?? false)), here = new Map(near.map((d) => [d.key, d]));
    for (const [key, dog] of this.dogs) {
      dog.wanted = want.has(key);
      dog.fade.value = Math.min(1, Math.max(0, dog.fade.value + (dog.wanted ? dt : -dt) / ULTRA_DOGS.fade));
      if (!here.has(key) || !dog.wanted && dog.fade.value <= 0) { dog.dispose(); this.dogs.delete(key); }
    }
    for (const key of want) if (!this.dogs.has(key)) {
      const d = here.get(key)!, dog = new Dog(this.data[d.type], d.coat);
      // skok kamery nebo nový pes těsně před ní se neprolíná
      if (d.dist < ULTRA_DOGS.enter - 4) dog.fade.value = 1;
      this.dogs.set(key, dog); this.group.add(dog.mesh);
    }
  }
  /** nastaví pózu; vrací, jestli podrobný pes jednoduchého celého zakrývá */
  pose(key: object, x: number, y: number, z: number, h: number, p: DogPose): boolean {
    const dog = this.dogs.get(key);
    if (!dog) return false;
    dog.pose(x, y, z, h, p);
    return dog.fade.value >= 1;
  }
  detailed(key: object): boolean { return (this.dogs.get(key)?.fade.value ?? 0) > 0.5; }
  dispose(): void {
    for (const d of this.dogs.values()) d.dispose();
    this.dogs.clear(); this.group.removeFromParent(); this.leashes.mesh.geometry.dispose(); this.leashes.mesh.material.dispose();
    for (const d of Object.values(this.data)) d.geometry.dispose();
  }
}
