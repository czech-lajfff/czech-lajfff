import * as THREE from 'three';
import { applyLampLight } from '../world/lampLight';

/** společné pro obě varianty látky; mění je ParachuteMesh */
export const canopyUniforms = {
  /** 0 = napnutý vrchlík, 1 = splasklá látka na zemi */
  uSlack: { value: 0 },
  /** o kolik metrů ke Slunci se čte stín: horní potah nestíní spodnímu, stromy a domy ano */
  uLift: { value: 0 },
};

/** rozsah stínové kamery v metrech (Sky a UltraShadows: 1 až 600 m) */
const SHADOW_DEPTH = 599;
/** poloviční šířka šňůry na metr vzdálenosti: aspoň asi 1,5 px, dál než 45 m už nesílí */
const LINE_MIN = 0.0016;

/**
 * Nylon vrchlíku a šňůry v jednom materiálu. Atributy geometrie:
 * `aCloth` = (šířka v komorách, délka tětivy v m, druh: 1 látka, −1 šňůra, 0 ostatní), `aLine` = (směr šňůry, ± poloviční šířka).
 * Šňůra je pás natočený ke kameře. Látkou prosvítá Slunce, švy jsou v obou variantách; mřížka a drobné záhyby jen v Ultra.
 */
export function canopyMaterial(ultra: boolean): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, side: THREE.DoubleSide });
  if (ultra) mat.defines = { ...mat.defines, NYLON: '' };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, canopyUniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aCloth; attribute vec4 aLine; varying vec3 vCloth; uniform float uLift;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vCloth = aCloth;
if (aLine.w != 0.0) {
  vec3 eye = (modelViewMatrix * vec4(transformed, 1.0)).xyz, along = mat3(modelViewMatrix) * aLine.xyz;
  vec3 side = cross(along, -eye);
  side /= max(length(side), 1e-5);
  float wide = max(abs(aLine.w), min(-eye.z, 45.0) * ${LINE_MIN} / projectionMatrix[1][1]);
  transformed += (side * sign(aLine.w) * wide) * mat3(modelViewMatrix);
  vNormal = normalize(normalize(-eye) + viewMatrix[1].xyz);
}`)
      .replace('#include <shadowmap_vertex>', `#include <shadowmap_vertex>
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
vDirectionalShadowCoord[0].z -= uLift / ${SHADOW_DEPTH}.0;
#if NUM_DIR_LIGHT_SHADOWS > 1
vDirectionalShadowCoord[1].z -= uLift / ${SHADOW_DEPTH}.0;
#endif
#endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vCloth; uniform float uSlack;
const float CELL = 0.84;
float seamAt(float x) { return (0.5 - abs(fract(x) - 0.5)) * CELL; }
#ifdef NYLON
float ridge(float x) { return 1.0 - abs(sin(x)); }
float folds(vec2 p) {
  float slack = 0.022 * ridge(p.x * 5.1 + 1.7 * sin(p.y * 4.3)) + 0.010 * ridge(p.y * 11.0 + 2.1 * sin(p.x * 7.3));
  float tight = 0.004 * exp(-9.0 * seamAt(p.x / CELL)) * sin(p.y * 38.0);
  return mix(tight, slack, uSlack);
}
#endif`)
      .replace('#include <color_fragment>', `#include <color_fragment>
if (vCloth.z > 0.5) {
  float px = fwidth(vCloth.x) * CELL + 0.002;
  float seam = (1.0 - smoothstep(0.011, 0.011 + px, seamAt(vCloth.x))) * clamp(0.02 / px, 0.2, 1.0);
  diffuseColor.rgb *= 1.0 - 0.42 * seam;
  #ifdef NYLON
  vec2 g = vec2(vCloth.x * CELL, vCloth.y) * 80.0, gw = fwidth(g), cell = 0.5 - abs(fract(g) - 0.5);
  vec2 thread = (1.0 - smoothstep(vec2(0.07), vec2(0.07) + gw, cell)) * (1.0 - smoothstep(vec2(0.25), vec2(0.7), gw));
  diffuseColor.rgb *= 0.98 + 0.13 * max(thread.x, thread.y);
  #endif
}`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
if (vCloth.z < -0.5) normal = nonPerturbedNormal = normalize(vNormal);
#ifdef NYLON
{
  vec2 p = vec2(vCloth.x * CELL, vCloth.y), dx = dFdx(p), dy = dFdy(p);
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
  float h = folds(p), det = dot(sx, r1);
  vec3 grad = sign(det) * ((folds(p + dx) - h) * r1 + (folds(p + dy) - h) * r2);
  // z dálky jsou záhyby menší než pixel
  float near = 1.0 - smoothstep(0.06, 0.2, max(length(dx), length(dy)));
  if (vCloth.z > 0.5 && abs(det) > 1e-9) normal = normalize(abs(det) * normal - near * grad);
}
#endif`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
// tenkou látkou projde část Slunce (už se stínem) na odvrácenou stranu, nejvíc při pohledu proti němu
void RE_Direct_Canopy(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
  RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  if (vCloth.z > 0.5) {
    float back = saturate(dot(-geometryNormal, directLight.direction)), glow = pow(saturate(dot(-geometryViewDir, directLight.direction)), 6.0);
    reflectedLight.directDiffuse += directLight.color * back * (0.5 + 0.6 * glow) * BRDF_Lambert(material.diffuseColor * (0.45 + 0.55 * material.diffuseColor));
  }
}
#undef RE_Direct
#define RE_Direct RE_Direct_Canopy
#define SHADOW_BACK // světlo zezadu: stín i na odvrácené straně (core/cityLighting.ts)`);
  };
  mat.customProgramCacheKey = () => `vrchlik-${ultra ? 'ultra' : 'zaklad'}`;
  applyLampLight(mat, 'object');
  return mat;
}
