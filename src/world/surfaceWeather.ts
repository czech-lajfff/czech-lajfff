import * as THREE from 'three';
import { roofGLSL } from './roofs';

/** počasí na povrchu světa, sdílené materiály budov, památek, mostů a stromů (nastavuje city/Weather.ts) */
export const surfaceUniforms = {
  /** sněhová pokrývka 0–1 */
  uSnowTop: { value: 0 },
  /** mapa střech kolem kamery (world/roofs.ts), plní ji Weather */
  uRoof: { value: null as THREE.DataTexture | null }, uRoofAt: { value: new THREE.Vector3() },
  uRoofBase: { value: new THREE.Vector2() },
  /** poprašek na strmých střechách památek; jen v úrovni Ultra, jinak 0 (world/ultra/landmarks) */
  uSnowSteep: { value: 0 },
  /** okamžitý vítr v m/s (x = východ, z = jih) */
  uWindVec: { value: new THREE.Vector2() },
  uWindTime: { value: 0 },
  /** zastínění země zástavbou podle výšky Slunce (groundShade.ts, nastavuje Sky) */
  uShadeK: { value: 0 },
  /** násobek barvy trávníku podle ročního období (seasons.ts, nastavuje Terrain); tráva na korunách hradeb v Ultra */
  uTurf: { value: new THREE.Vector3(1, 1, 1) },
};

export const SNOW = 'vec3(0.84, 0.865, 0.91)';

// +Z vede k jihu. Sníh drží déle na mírných a severních rovinách.
const roofSnowGLSL = `
float roofSnowCoverage(vec2 xz, vec3 roofNormal, float rise, float cover) {
  vec3 n = inverseTransformDirection(roofNormal, viewMatrix);
  float steep = smoothstep(0.06, 0.55, 1.0 - n.y);
  float retention = 0.95 - 2.0 * steep - 4.3 * n.z;
  // Vzdálenost roviny od počátku je po celé ploše stejná, včetně
  // rozdělení na trojúhelníky. Jemně odliší podobně natočené roviny.
  float plane = dot(n, cameraPosition) - dot(roofNormal, vViewPosition);
  retention += 0.22 * sin(plane * 0.61);
  float snow = cover / (cover + (1.0 - cover) * exp2(-retention));

  // Jen jemný okraj tání. Podpixlový detail se při vzdalování vytratí.
  vec2 p = xz * 11.0;
  vec2 footprint = fwidth(p);
  float detail = 1.0 - smoothstep(0.4, 1.0, max(footprint.x, footprint.y));
  float grain = sin(p.x + p.y * 0.29) * sin(p.y - p.x * 0.37);
  if (rise < 0.0) return snow;
  float edge = 0.09 + 0.82 * rise / (rise + 2.7);
  float width = clamp(0.025 + 0.5 * fwidth(edge), 0.025, 0.07);
  edge += 0.014 * grain * detail;
  float bank = smoothstep(edge - width, edge + width, snow);
  return mix(snow, bank, 0.90);
}
`;

/**
 * Sníh na plochách otočených nahoru (střechy, koruny, zábradlí): na rovných celý, na strmých jehlanech věží se neudrží.
 * `steep` přidá v Ultra řídký poprašek na strmé střechy, `roofXZ` (poloha ve světě v shaderu) odtávání střech domů,
 * `sheltered` = drobnost na zemi: pod střechou na ní sníh neleží, `mask` = výraz GLSL 0–1, kam sníh padá (bez něj všude),
 * `indoor` = podmínka GLSL i se závorkami pro plochy uvnitř budovy. Řetězí onBeforeCompile, volat před první kompilací.
 */
export function applySnow(mat: THREE.MeshStandardMaterial, strength = 1, steep = false, roofXZ?: string, sheltered = false, mask?: string, indoor?: string): void {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    sh.uniforms.uSnowTop = surfaceUniforms.uSnowTop;
    if (sheltered) { sh.uniforms.uRoof = surfaceUniforms.uRoof; sh.uniforms.uRoofAt = surfaceUniforms.uRoofAt; }
    if (steep) sh.uniforms.uSnowSteep = surfaceUniforms.uSnowSteep;
    const up = 'dot(normal, viewMatrix[1].xyz)';
    const lie = steep ? `max(smoothstep(0.3, 0.62, ${up}), uSnowSteep * smoothstep(0.1, 0.34, ${up}))` : `smoothstep(0.3, 0.62, ${up})`;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uSnowTop;${steep ? '\nuniform float uSnowSteep;' : ''}${roofXZ ? roofSnowGLSL : ''}${sheltered ? roofGLSL : ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (uSnowTop > 0.0) {
  float snowLie = ${lie}, snowTop = uSnowTop * ${strength.toFixed(2)}${mask ? ` * (${mask})` : ''};
  ${roofXZ ? `if (snowLie > 0.0 && snowTop < 1.0) snowTop = roofSnowCoverage(${roofXZ}, nonPerturbedNormal, vRoofRise, snowTop);` : ''}
  ${sheltered ? 'if (snowLie > 0.0) snowTop *= 1.0 - roofDry(cameraPosition - vViewPosition * mat3(viewMatrix));' : ''}
  ${indoor ? `if ${indoor} snowLie = 0.0;` : ''}
  diffuseColor.rgb = mix(diffuseColor.rgb, ${SNOW}, snowTop * snowLie);
}`);
  };
  mat.customProgramCacheKey = () => `${prevKey}|snow:${strength}${steep ? ':steep' : ''}${roofXZ ? `:${roofXZ}` : ''}${sheltered ? ':sheltered' : ''}${mask ? `:${mask}` : ''}${indoor ? `:indoor ${indoor}` : ''}`;
}

/** Barva rozježděné břečky na asfaltu. */
const SLUSH = 'vec3(0.14, 0.115, 0.09)';
/**
 * Projetá vozovka mostu: x = podíl sněhu, y = podíl břečky. `q` je poloha napříč a podél jízdy v metrech, `lane` šířka pruhu,
 * `px` velikost obrazového bodu na zemi. Kola nechávají v pruhu dvě obnažené stopy (rozchod jako v `roadSnow`), zbytky
 * sněhu mezi nimi jsou protažené ve směru jízdy. Z dálky přejde kresba v průměr, aby se netřpytila.
 */
const plowedSnowGLSL = `
float plowedHash(vec2 p) { p = fract(mod(p, 256.0) * vec2(0.1031, 0.11369)); p += dot(p, p + 34.56); return fract(p.x * p.y); }
float plowedNoise(vec2 p) {
  vec2 c = floor(p), f = smoothstep(vec2(0.0), vec2(1.0), fract(p));
  return mix(mix(plowedHash(c), plowedHash(c + vec2(1, 0)), f.x), mix(plowedHash(c + vec2(0, 1)), plowedHash(c + 1.0), f.x), f.y);
}
vec2 plowedSnow(vec2 q, float lane, float px) {
  float n = plowedNoise(vec2(q.x * 1.7, q.y * 0.12)), m = plowedNoise(vec2(q.x * 5.0 + 9.0, q.y * 0.45));
  float wheel = abs(abs(mod(q.x, lane) - lane * 0.5) - 0.76);
  float ridge = smoothstep(0.12, 0.52, wheel + 0.34 * (n - 0.5) + 0.16 * (m - 0.5));
  ridge = mix(ridge, 0.55, smoothstep(0.15, 0.6, px)); n = mix(n, 0.5, smoothstep(0.2, 0.8, px));
  return vec2(0.02 + ridge * (0.08 + 0.26 * n), 0.16 + 0.30 * ridge);
}`;
/** počátek a směr mostu; `turn` = staničení, od kterého se jezdí napříč (křižovatka na nábřeží) */
export interface RoadwayAxis { x: number; z: number; ux: number; uz: number; turn: number }

/**
 * Sníh na vozovce namalované do textury (Štefánikův most): stejné podíly jako rozježděné pruhy a koleje
 * v `roadSnow` (roads/RoadMeshes.ts). Místa bez vozovky jsou v textuře průhledná, ty zasněží deska pod ní.
 */
export function applyRoadwaySnow(mat: THREE.MeshStandardMaterial, axis: RoadwayAxis): void {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    sh.uniforms.uSnowTop = surfaceUniforms.uSnowTop;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSnowXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSnowXZ = (modelMatrix * vec4(position, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uSnowTop; varying vec2 vSnowXZ;
${plowedSnowGLSL}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (uSnowTop > 0.0) {
  // podél mostu, na křižovatce u tunelu podél nábřeží
  vec2 d = vSnowXZ - vec2(${axis.x.toFixed(3)}, ${axis.z.toFixed(3)}), q = vec2(dot(d, vec2(${(-axis.uz).toFixed(6)}, ${axis.ux.toFixed(6)})), dot(d, vec2(${axis.ux.toFixed(6)}, ${axis.uz.toFixed(6)})));
  float px = max(fwidth(q.x), fwidth(q.y));
  vec2 k = mix(plowedSnow(q, 3.0, px), plowedSnow(q.yx, 3.0, px), smoothstep(${axis.turn.toFixed(1)} - 8.0, ${axis.turn.toFixed(1)} + 8.0, q.y));
  diffuseColor.rgb = mix(diffuseColor.rgb, ${SLUSH}, uSnowTop * k.y);
  diffuseColor.rgb = mix(diffuseColor.rgb, ${SNOW}, uSnowTop * k.x);
}`);
  };
  mat.customProgramCacheKey = () => `${prevKey}|roadway-snow`;
}
