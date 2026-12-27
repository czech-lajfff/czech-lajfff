// Shared car-damage vertex/fragment shader used by the detailed player car and the two CarBatch draws.
import { withHeadlights } from './headlights';
import * as THREE from 'three';
import type { CarDamageState } from './carDamage';

export interface CarDamageUniforms {
  dent: { value: THREE.Vector4 };
  normal: { value: THREE.Vector4 };
  flags: { value: THREE.Vector4 };
}

function sync(uniforms: CarDamageUniforms, damage: CarDamageState): void {
  uniforms.dent.value.set(damage.x, damage.y, damage.z, damage.depth);
  uniforms.normal.value.set(damage.nx, damage.ny, damage.nz, damage.radius);
  uniforms.flags.value.set(damage.brokenMask, Number(damage.hazards), damage.strength, 1);
}

function injectDamageShader(shader: { vertexShader: string; fragmentShader: string }, useTexture: boolean): void {
  const declarations = useTexture
    ? 'uniform sampler2D uCarDamage;\nvec4 carDent; vec4 carNormal; vec4 carFlags;'
    : 'uniform vec4 uCarDent; uniform vec4 uCarNormal; uniform vec4 uCarFlags;\nvec4 carDent; vec4 carNormal; vec4 carFlags;';
  const fetch = useTexture
    ? `int carDamageId = int(getIndirectIndex(gl_DrawID));
carDent = texelFetch(uCarDamage, ivec2(carDamageId, 0), 0);
carNormal = texelFetch(uCarDamage, ivec2(carDamageId, 1), 0);
carFlags = texelFetch(uCarDamage, ivec2(carDamageId, 2), 0);`
    : 'carDent = uCarDent; carNormal = uCarNormal; carFlags = uCarFlags;';
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>
// Ultra má svítilnu a okno spolu s materiálem v aInfo (ultra/carMaterials.ts)
#ifdef CAR_INFO
#define aLamp aInfo.y
#define aWindow aInfo.z
#else
attribute float aLamp;
attribute float aWindow;
#endif
varying float vCarLampBroken;
varying float vCarBrokenMask;
varying float vCarSoot;
varying float vCarWindowKind;
${declarations}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
${fetch}
vCarLampBroken = 0.0;
vCarBrokenMask = carFlags.x;
vCarSoot = 0.0;
vCarWindowKind = aWindow;
// materiál může určit díly, kterými promáčklina nepohne
#ifndef CAR_RIGID
#define CAR_RIGID false
#endif
if (carDent.w > 0.0 && carFlags.w > 0.0 && !(CAR_RIGID)) {
  vec3 carDentDelta = position - carDent.xyz;
  vec3 carDentMetric = carDentDelta;
  float longitudinal = smoothstep(0.5, 0.85, abs(carNormal.z));
  // Front panels and lamp housings share the same deformation across the nose.
  carDentMetric.x *= mix(1.0, 0.56, longitudinal);
  carDentMetric.y *= mix(1.0, 0.60, longitudinal);
  float carDentFalloff = exp(-dot(carDentMetric, carDentMetric) / max(carNormal.w * carNormal.w, 0.04));
  transformed -= normalize(carNormal.xyz + vec3(0.0, 0.00001, 0.0)) * carDent.w * carDentFalloff;
  vCarSoot = carDentFalloff * clamp(carFlags.z, 0.0, 1.0);
}
if (aLamp > 0.5 && carFlags.x > 0.0) {
  float carLampBit = exp2(aLamp - 1.0);
  vCarLampBroken = mod(floor(carFlags.x / carLampBit), 2.0);
}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
varying float vCarLampBroken;
varying float vCarBrokenMask;
varying float vCarSoot;
varying float vCarWindowKind;`)
    .replace('#include <color_fragment>', `#include <color_fragment>
if (vCarLampBroken > 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.018, 0.021, 0.023), 0.97);
if (vCarSoot > 0.001) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.075, 0.062, 0.052), vCarSoot * 0.62);
if (vCarWindowKind > 0.5) {
  float brokenWindow = 0.0;
  if (vCarWindowKind < 1.5) {
    brokenWindow = step(0.5, mod(floor(vCarBrokenMask), 2.0)) + step(0.5, mod(floor(vCarBrokenMask / 2.0), 2.0));
  } else if (vCarWindowKind < 2.5) {
    brokenWindow = step(0.5, mod(floor(vCarBrokenMask / 4.0), 2.0)) + step(0.5, mod(floor(vCarBrokenMask / 8.0), 2.0));
  } else if (vCarWindowKind < 6.0) {
    brokenWindow = step(0.5, mod(floor(vCarBrokenMask), 2.0)) + step(0.5, mod(floor(vCarBrokenMask / 4.0), 2.0));
  } else {
    brokenWindow = step(0.5, mod(floor(vCarBrokenMask / 2.0), 2.0)) + step(0.5, mod(floor(vCarBrokenMask / 8.0), 2.0));
  }
  if (brokenWindow > 0.5) discard;
}`);
}

/** `Material.clone()` shader nepřenáší: bez toho by klon přišel o masku laku, odraz skel a světlo lamp. */
export function cloneCarMaterial(base: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const m = base.clone();
  m.onBeforeCompile = base.onBeforeCompile;
  m.customProgramCacheKey = base.customProgramCacheKey.bind(base);
  withHeadlights(m);
  return m;
}

/** Adds per-vehicle damage to an ordinary (non-instanced) car body material. */
export function applyCarDamageUniforms(material: THREE.MeshStandardMaterial, damage: CarDamageState): () => void {
  const baseKey = material.customProgramCacheKey();
  const uniforms: CarDamageUniforms = {
    dent: { value: new THREE.Vector4() },
    normal: { value: new THREE.Vector4(0, 0, 1, 0.5) },
    flags: { value: new THREE.Vector4() },
  };
  sync(uniforms, damage);
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.uniforms.uCarDent = uniforms.dent;
    shader.uniforms.uCarNormal = uniforms.normal;
    shader.uniforms.uCarFlags = uniforms.flags;
    injectDamageShader(shader, false);
  };
  material.customProgramCacheKey = () => `${baseKey}|car-damage-uniform`;
  return () => sync(uniforms, damage);
}

/** Adds a texture-backed per-instance damage record to a BatchedMesh material. */
export function applyCarDamageTexture(material: THREE.MeshStandardMaterial, texture: THREE.DataTexture): void {
  const baseKey = material.customProgramCacheKey();
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.uniforms.uCarDamage = { value: texture };
    injectDamageShader(shader, true);
  };
  material.customProgramCacheKey = () => `${baseKey}|car-damage-texture`;
}

