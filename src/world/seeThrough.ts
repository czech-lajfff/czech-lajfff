import * as THREE from 'three';
import { MAX_GONE, WholeFades, type Obstacle } from './wholeFade';

/**
 * Průhled na postavu (#1421). Strom nebo lampa u kamery nebo mezi ní a postavou zmizí vždy celá (`WholeFades`), štít
 * s markýzou také (`applyFade`; kdy, rozhoduje `ShopSigns.seeThrough`). Jen dlouhý živý plot se rozpustí po bodech kolem výhledu.
 * Je to jen `discard` v hlavním průchodu: stín zůstává celý a nepřibývá draw call.
 */

/**
 * Kamera hráče a od ní vektor ke středu postavy, obojí ve světových osách: zrcadlo řeky kreslí tytéž materiály jinou kamerou.
 * w = 1 zapnuto, 0 vypnuto (první osoba, vozidlo, volná kamera).
 */
const uSeeFrom = { value: new THREE.Vector3() }, uSeeThrough = { value: new THREE.Vector4() };

/** celé schované předměty: x, z, podíl zmizení 0–1; platí prvních `uSeeCount` */
const uSeeGone = { value: Array.from({ length: MAX_GONE }, () => new THREE.Vector4()) }, uSeeCount = { value: 0 };
const fades = new WholeFades();

/** do téhle vzdálenosti od kamery (m) není vidět nic, pak se krytí vrací */
export const SEE_NEAR = 1.5;
export const SEE_NEAR_BAND = 0.7;
/** poloměr volného výhledu kolem postavy (m) a šířka přechodu; svisle je oblast 2,2× vyšší */
export const SEE_RADIUS = 0.5;
export const SEE_RADIUS_BAND = 0.45;
/** co je u postavy blíž než tenhle zlomek dráhy, zůstane celé: strom vedle ní se nemá rozpouštět */
export const SEE_END = 0.88;
const SEE_TALL = 2.2;

/** zahodí bod podle krytí `keep` (0–1) v mřížce 4 × 4 */
const dither = (keep: string): string => `
    ivec2 sp = ivec2(gl_FragCoord.xy) & 3, sq = sp >> 1;
    if (float(4 * (2 * ((sp.x ^ sp.y) & 1) + (sp.y & 1)) + 2 * (sq.x ^ sq.y) + sq.y) + 0.5 > ${keep} * 16.0) discard;`;

const f = (n: number): string => n.toFixed(3);
const GLSL = `
if (vSeeGone > 0.0) {${dither('(1.0 - vSeeGone)')}
} else if (vSeeGone < 0.0 && uSeeThrough.w > 0.0) {
  vec3 seeP = cameraPosition - uSeeFrom - vViewPosition * mat3(viewMatrix);
  float seeKeep = smoothstep(${f(SEE_NEAR)}, ${f(SEE_NEAR + SEE_NEAR_BAND)}, length(seeP));
  float seeT = dot(seeP, uSeeThrough.xyz) / dot(uSeeThrough.xyz, uSeeThrough.xyz);
  vec3 seeD = seeP - uSeeThrough.xyz * seeT;
  seeD.y /= ${f(SEE_TALL)};
  seeKeep = min(seeKeep, max(smoothstep(${f(SEE_RADIUS)}, ${f(SEE_RADIUS + SEE_RADIUS_BAND)}, length(seeD)), smoothstep(${f(SEE_END)}, 1.0, seeT)));
  if (seeKeep < 1.0) {${dither('seeKeep')}
  }
}
`;

/** `seeGone(o)`: podíl zmizení předmětu s patou v `o` */
export const SEE_GONE = `
uniform vec4 uSeeGone[${MAX_GONE}]; uniform int uSeeCount;
float seeGone(vec3 o) {
  for (int i = 0; i < ${MAX_GONE}; i++) {
    if (i >= uSeeCount) break;
    vec2 d = abs(uSeeGone[i].xy - o.xz);
    if (d.x + d.y < 0.02) return uSeeGone[i].z;
  }
  return 0.0;
}`;
export const seeGoneUniforms = { uSeeGone, uSeeCount };

/**
 * Instance materiálu zmizí celá, když zakrývá postavu; volat před první kompilací, až po nastavení ostatních úprav shaderu.
 * `origin` = pata instance, `hedge` = podmínka pro živý plot, který se rozpouští po bodech (obojí GLSL ve vertex shaderu).
 */
export function applySeeThrough<T extends THREE.MeshLambertMaterial | THREE.MeshStandardMaterial>(mat: T, origin = 'instanceMatrix[3].xyz', hedge = 'false'): T {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey;
  mat.customProgramCacheKey = function () { return `${key.call(this)}|see`; };
  mat.onBeforeCompile = function (sh, renderer) {
    prev.call(this, sh, renderer);
    Object.assign(sh.uniforms, { uSeeFrom, uSeeThrough }, seeGoneUniforms);
    sh.vertexShader = sh.vertexShader
      .replace('void main() {', `${SEE_GONE}\nflat varying float vSeeGone;\nvoid main() {\n  vSeeGone = 0.0;`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
vSeeGone = ${hedge} ? -1.0 : seeGone(${origin});
if (vSeeGone >= 1.0) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);`);
    sh.fragmentShader = sh.fragmentShader.replace('void main() {', `uniform vec3 uSeeFrom; uniform vec4 uSeeThrough; flat varying float vSeeGone;\nvoid main() {${GLSL}`);
  };
  return mat;
}

/**
 * Vrcholy materiálu mizí podle atributu `aFade` (0 = celé, 1 = nic); volat před první kompilací.
 * S `far` se navíc rozpustí i podle vzdálenosti od kamery, od `from` do `to` metrů.
 */
export function applyFade<T extends THREE.Material>(mat: T, far?: { from: number; to: number }): T {
  const away = far ? `max(aFade, clamp((distance((modelMatrix * vec4(position, 1.0)).xyz, cameraPosition) - ${far.from.toFixed(1)}) / ${(far.to - far.from).toFixed(1)}, 0.0, 1.0))` : 'aFade';
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey;
  mat.customProgramCacheKey = function () { return `${key.call(this)}|fade${far ? `${far.from}-${far.to}` : ''}`; };
  mat.onBeforeCompile = function (sh, renderer) {
    prev.call(this, sh, renderer);
    sh.vertexShader = sh.vertexShader.replace('void main() {', `attribute float aFade; varying float vFade;\nvoid main() {\n  vFade = ${away};`);
    sh.fragmentShader = sh.fragmentShader.replace('void main() {', `varying float vFade;\nvoid main() {\n  if (vFade > 0.0) {${dither('(1.0 - vFade)')}\n  }`);
  };
  return mat;
}

/** jednou za snímek po poslední změně kamery; `feet` = poloha postavy, null = vypnuto; `near` = stromy a lampy kolem kamery */
export function updateSeeThrough(camera: THREE.Camera, feet: Readonly<THREE.Vector3> | null, near: Iterable<Obstacle> = [], dt = 0): void {
  uSeeCount.value = fades.update(near, camera.position, feet, dt, uSeeGone.value);
  if (!feet) { uSeeThrough.value.w = 0; return; }
  const c = uSeeFrom.value.copy(camera.position);
  // střed těla je 1 m nad nohama
  uSeeThrough.value.set(feet.x - c.x, feet.y + 1 - c.y, feet.z - c.z, 1);
}

export const seeThroughState = (): THREE.Vector4 => uSeeThrough.value;
