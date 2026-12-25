// Peřeje slalomového kanálu v Ultra: jen pěna, a to z téže krajky a se stejným osvětlením jako zbytek řeky. Vodu pod ní
// kreslí riverShader.ts, vlastní barvu proto nepřidává. Mimo Ultra zůstává jednodušší materiál z TrojaSlalom.ts.
import * as THREE from 'three';

/** začátky peřejí podél kanálu (m), stejná místa jako vlny v river.ts */
export const RAPIDS = [48, 101, 166, 229, 286, 352] as const;

const smooth = (a: number, b: number, x: number): number => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Síla peřeje 0–1 v místě `station` (m po proudu) a `lateral` (0 = střed, 1 = stěna); stejný výpočet jako v shaderu.
 * Pěna začíná u stěn a k ose se svírá až níž, uprostřed tak zůstává hladký jazyk vody, a po proudu dlouze dojíždí.
 */
export function rapidAt(station: number, lateral: number): number {
  let best = 0;
  for (const start of RAPIDS) {
    const d = station - start + 2 - 4.5 * (1 - lateral);
    best = Math.max(best, smooth(-1.2, 1, d) * Math.exp(-Math.max(d, 0) / 7));
  }
  return best;
}

/** GLSL obdoba `rapidAt` */
export const RAPID_GLSL = /* glsl */ `
float rapidAt(float s, float lateral) {
  float best = 0.0;
  #define RAPID(START) { float d = s - START + 2.0 - 4.5 * (1.0 - lateral); best = max(best, smoothstep(-1.2, 1.0, d) * exp(-max(d, 0.0) / 7.0)); }
  ${RAPIDS.map((r) => `RAPID(${r.toFixed(1)})`).join(' ')}
  return best;
}`;

const VERTEX = /* glsl */ `
varying vec2 vUv; varying vec3 vP;
#include <fog_pars_vertex>
WAVE
void main() {
  vUv = uv;
  vec3 p = position;
  p.y += waveHeightAt(uv.y, uTime);
  vP = p;
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAGMENT = /* glsl */ `
#include <common>
#include <lights_pars_begin>
#include <fog_pars_fragment>
uniform float uTime, uWidth;
uniform sampler2D uFoamMap;
varying vec2 vUv; varying vec3 vP;
${RAPID_GLSL}
void main() {
  float s = vUv.y, x = (vUv.x - 0.5) * uWidth, lateral = abs(vUv.x - 0.5) * 2.0, rapid = rapidAt(s, lateral);
  // vzor nese proud, dvě vrstvy různě rychle, takže se pěna cestou mění
  vec2 q = vec2(x, s - uTime * 1.7), r = vec2(x + 0.6 * sin(s * 0.35), s - uTime * 1.35);
  float tongues = texture2D(uFoamMap, vec2(r.x / 9.0, r.y / 37.0)).r;
  float c = rapid * (0.30 + 0.55 * tongues) + 0.10 * smoothstep(0.55, 0.95, tongues) + 0.16 * smoothstep(0.72, 0.95, lateral) * tongues;
  c = min(c, 0.8) * (1.0 - smoothstep(0.95, 1.0, lateral)) * smoothstep(EDGE0, EDGE0 + 6.0, s) * (1.0 - smoothstep(EDGE1 - 8.0, EDGE1, s));
  float big = texture2D(uFoamMap, q / 5.3).r, fine = texture2D(uFoamMap, r.yx / 1.7).r;
  float v = big * 0.62 + fine * 0.38, edge = 0.19 + 0.06 * c, need = 0.5 + 0.40 * (1.0 - 2.0 * c);
  float film = smoothstep(need - edge, need + edge, v) * mix(0.35 + 0.65 * fine, 1.0, c) * smoothstep(0.0, 0.42, c);
  // z dálky splyne krajka v průměr
  film = mix(film, pow(max(c, 0.0), 1.25) * 0.85, smoothstep(50.0, 220.0, distance(cameraPosition, vP)));
  if (film < 0.004) discard;
  vec3 L = vec3(0.0, 1.0, 0.0), sunE = vec3(0.0), skyE = ambientLightColor;
#if NUM_DIR_LIGHTS > 0
  L = inverseTransformDirection(directionalLights[0].direction, viewMatrix);
  sunE = directionalLights[0].color * step(0.0, L.y);
#endif
#if NUM_HEMI_LIGHTS > 0
  skyE += hemisphereLights[0].skyColor;
#endif
  vec3 bubbles = vec3(0.70, 0.71, 0.69) * RECIPROCAL_PI * (skyE + sunE * (0.35 + 0.65 * max(L.y, 0.0)));
  gl_FragColor = vec4(bubbles, film * 0.92);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/** textura pěny, dokud řeku kreslí Ultra; jinak null */
export function ultraFoam(river: THREE.Object3D | null | undefined): THREE.Texture | null {
  const m = (river as THREE.Mesh | null | undefined)?.material as THREE.ShaderMaterial | undefined;
  return (m?.name === 'ultra:voda' && (m.uniforms?.uFoamMap?.value as THREE.Texture | undefined)) || null;
}

/** `wave` = GLSL s `uTime` a `waveHeightAt`, tatáž vlna zvedá loď; `from`–`to` = úsek kanálu v m, `width` = šířka pásu */
export function rapidsMaterial(foam: THREE.Texture, wave: string, time: THREE.IUniform, from: number, to: number, width: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: 'ultra:peřeje', lights: true, fog: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uTime: time, uWidth: { value: width }, uFoamMap: { value: foam },
    },
    vertexShader: VERTEX.replace('WAVE', () => wave),
    fragmentShader: FRAGMENT.replaceAll('EDGE0', from.toFixed(1)).replaceAll('EDGE1', to.toFixed(1)), side: THREE.DoubleSide, forceSinglePass: true,
  });
}
