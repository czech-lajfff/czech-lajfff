// Materiál poutě: barvy vrcholů a povrch `aFinish` (FINISH v carver.ts), takže dřevo, lak, zlacení, zrcadla i žárovky
// kreslí jedna dávka. Večer atrakci osvětlují vlastní žárovky; jejich světlo se počítá z polohy v soustavě atrakce.
import * as THREE from 'three';
import { surfaceUniforms } from '../world/surfaceWeather';

export interface FairUniforms {
  /** svítí žárovky (0–1) */
  uBulbs: { value: number };
  /** podíl umělého světla podle tmy (0–1) */
  uGlow: { value: number };
  uTime: { value: number };
  /** 1 = scéna má odrazy okolí (Ultra), zlato smí být kov */
  uMirror: { value: number };
}

export interface FairLook {
  /** název programu */
  key: string;
  /** od jaké výšky leží na plochách sníh (nižší jsou pod střechou), číslo nebo výraz GLSL */
  snowY: number | string;
  /** výraz GLSL: umělé světlo na místě `p` s normálou `n` v soustavě atrakce; `fairLamp(p, n, x, y, z)` je jedna lampa */
  lamp: string;
  /** poloha vůči vlastnímu počátku dílu, ne celé dávky (stánky) */
  local?: boolean;
  /** o kolik nejvýš se žárovka v noci zvětší s dálkou (m), aby zůstala vidět jako svítící bod */
  grow?: number;
}

export function fairMaterial(look: FairLook): { material: THREE.MeshStandardMaterial; uniforms: FairUniforms } {
  const uniforms: FairUniforms = { uBulbs: { value: 0 }, uGlow: { value: 0 }, uTime: { value: 0 }, uMirror: { value: 0 } };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms, { uSnowTop: surfaceUniforms.uSnowTop });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aFinish;
varying float vFinish;
varying vec3 vRide;
varying vec3 vRideN;${look.grow ? '\nuniform float uGlow;' : ''}`)
      .replace('#include <project_vertex>', `${look.grow ? `#ifdef USE_BATCHING
if (aFinish > 2.9) transformed += objectNormal * uGlow * min(${look.grow.toFixed(3)}, 0.003 * distance(cameraPosition, (modelMatrix * batchingMatrix * vec4(transformed, 1.0)).xyz));
#endif
` : ''}#include <project_vertex>
vFinish = aFinish;
vRide = transformed; vRideN = objectNormal;
#if defined(USE_BATCHING) && ${look.local ? 0 : 1}
vRide = (batchingMatrix * vec4(transformed, 1.0)).xyz; vRideN = mat3(batchingMatrix) * objectNormal;
#endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uBulbs, uGlow, uTime, uMirror, uSnowTop;
varying float vFinish;
varying vec3 vRide;
varying vec3 vRideN;
float fairLamp(vec3 p, vec3 n, float x, float y, float z) {
  vec3 l = vec3(x, y, z) - p;
  float d2 = dot(l, l);
  return max(0.0, dot(n, l) * inversesqrt(d2 + 0.01) * 0.75 + 0.25) / (1.0 + 0.16 * d2);
}
float fairGlow(vec3 p, vec3 n) {
  ${look.lamp}
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float isBulb = step(2.9, vFinish), isMirror = step(1.5, vFinish) - isBulb, isGold = step(0.75, vFinish) - isMirror - isBulb;
float isLacquer = step(0.25, vFinish) - isGold - isMirror - isBulb;
vec3 rideN = normalize(vRideN);
if (isMirror > 0.5) {
  // odraz bez mapy okolí: dole prkna, nahoře světlý strop a nebe
  vec3 seen = inverseTransformDirection(reflect(-normalize(vViewPosition), normalize(vNormal)), viewMatrix);
  diffuseColor.rgb *= mix(vec3(0.42, 0.33, 0.26), vec3(0.95, 0.98, 1.0), smoothstep(-0.35, 0.3, seen.y + 0.08 * sin(seen.x * 9.0 + seen.z * 7.0)));
}
float roofSnow = uSnowTop * smoothstep(0.3, 0.8, rideN.y) * step(${typeof look.snowY === 'string' ? look.snowY : look.snowY.toFixed(2)}, vRide.y);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.865, 0.91), roofSnow);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.32, isLacquer); roughnessFactor = mix(roughnessFactor, 0.3, isGold); roughnessFactor = mix(roughnessFactor, 0.08, isMirror);
roughnessFactor = mix(roughnessFactor, 0.9, roofSnow);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
metalnessFactor = (isGold * mix(0.25, 0.85, uMirror) + isMirror * 0.75 * uMirror) * (1.0 - roofSnow);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (isBulb > 0.5) {
  float chase = 0.55 + 0.45 * smoothstep(0.2, 0.8, 0.5 + 0.5 * sin(uTime * 5.0 - vFinish * 8.3776));
  totalEmissiveRadiance += diffuseColor.rgb${look.grow ? ' * mix(vec3(1.0), diffuseColor.rgb, uGlow)' : ''} * uBulbs * chase * mix(0.9, 3.0, uGlow);
} else if (uGlow > 0.001) {
  totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.8, 0.52) * fairGlow(vRide, rideN) * uGlow * 1.15;
}`);
  };
  material.customProgramCacheKey = () => `fair-${look.key}`;
  return { material, uniforms };
}
