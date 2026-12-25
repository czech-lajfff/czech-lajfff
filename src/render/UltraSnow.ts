// Sněžení v Ultra: tři vrstvy vloček v jednom draw callu. Zblízka chomáče rozmazané jako mimo ostrost objektivu, dál drobné
// vločky a v dálce závoj; padají ve větru z Weather, protáhnou se ve směru letu a pod lampami se teple rozsvítí.
import * as THREE from 'three';
import { lampUniforms, lampVertexGlsl } from '../world/lampLight';
import { roofGLSL } from '../world/roofs';
import { CABIN_GLSL } from '../city/dryRoom';
import type { Weather } from '../city/Weather';

/** počet vloček ve vrstvách a hrana krychle kolem kamery (m); hrany dělí 1040 m, po kterých se opakuje posun větrem */
const LAYERS = [{ n: 5000, box: 10 }, { n: 11000, box: 26 }, { n: 20000, box: 104 }] as const;
const COUNT = LAYERS.reduce((sum, l) => sum + l.n, 0);

function flakes(): THREE.BufferGeometry {
  const seed = new Float32Array(COUNT * 3), look = new Float32Array(COUNT * 4);
  // zlatý řez místo náhody: vrstvy se prostřídají, takže slabší sněžení (kratší rozsah) ubere ze všech stejně
  const order: number[] = [];
  LAYERS.forEach((l, layer) => { for (let i = 0; i < l.n; i++) order.push((i + 0.5) / l.n * 4 + layer * 10); });
  order.sort((a, b) => (a % 10) - (b % 10));
  let s = 20261224;
  const rnd = (): number => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  order.forEach((o, i) => {
    seed.set([rnd(), rnd(), rnd()], i * 3);
    look.set([rnd(), rnd() * 6.283, Math.floor(o / 10), rnd()], i * 4);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(seed, 3));
  g.setAttribute('look', new THREE.BufferAttribute(look, 4));
  return g;
}

const VERTEX = /* glsl */ `
attribute vec4 look; // velikost, fáze, vrstva, náhoda
uniform float uTime, uHeight, uGround, uAhead; uniform vec3 uCam, uAmbient; uniform vec2 uWind, uDrift; uniform mat4 uView0; uniform float uShutter;
varying vec4 vShape; varying vec4 vCol; varying float vStretch;
${lampVertexGlsl()}
${roofGLSL}
${CABIN_GLSL}
void main() {
  float box = look.z < 0.5 ? ${LAYERS[0].box}.0 : look.z < 1.5 ? ${LAYERS[1].box}.0 : ${LAYERS[2].box}.0;
  float speed = 0.85 + 0.75 * look.w, w1 = 0.5 + 0.8 * look.x, w2 = 0.4 + 0.7 * look.w;
  vec3 p = position * box;
  // poryvy unášejí sousední vločky společně, vlastní kolébání má každá jiné
  vec2 swirl = vec2(sin(uTime * 0.45 + p.z * 0.25), cos(uTime * 0.38 + p.x * 0.25)) * 0.7;
  p.y -= uTime * speed;
  p.xz += uDrift + swirl + vec2(sin(uTime * w1 + look.y), cos(uTime * w2 + look.y)) * 0.32;
  // pod střechou se střední vrstva posune dopředu ke kraji, stejně jako déšť
  vec3 mid = uCam - (look.z > 0.5 && look.z < 1.5 ? vec3(viewMatrix[0][2], 0.0, viewMatrix[2][2]) / max(length(vec2(viewMatrix[0][2], viewMatrix[2][2])), 0.01) * uAhead * 1.4 : vec3(0.0));
  p = mod(p - mid + box * 0.5, box) + mid - box * 0.5;
  if (uCabinN > 0 && inCabin(p)) { vShape = vCol = vec4(0.0); vStretch = 1.0; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  vec3 v = vec3(uWind.x, -speed, uWind.y) + vec3(cos(uTime * w1 + look.y) * w1, 0.0, -sin(uTime * w2 + look.y) * w2) * 0.32;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float d = max(-mv.z, 0.05), px = projectionMatrix[1][1] * 0.5 * uHeight / d;
  float size = (look.z < 1.5 ? 0.006 + 0.013 * look.x * look.x : 0.022 + 0.03 * look.x) * px;
  // rozmazání pohybem (1/50 s) a mimo ostrost: blízká vločka je velká, měkká a průhledná
  vec2 streak = (viewMatrix * vec4(v, 0.0)).xy * 0.02 * px;
  // pohyb kamery od minulého snímku (chůze, jízda i otáčení) přepočtený na stejnou dobu
  vec4 mv0 = uView0 * vec4(p, 1.0);
  if (mv0.z < -0.05) streak += (mv.xy / d + mv0.xy / mv0.z) * px * d * uShutter;
  float blur = clamp(1.7 / d - 1.0, 0.0, 3.0) * 0.011 * uHeight, shown = max(size, 1.5 * uHeight / 720.0) + blur;
  float len = min(length(streak), shown * 2.2);
  vStretch = (shown + len) / shown;
  vShape = vec4(length(streak) > 0.01 ? normalize(vec2(streak.x, -streak.y)) : vec2(0.0, 1.0), look.y, smoothstep(7.0, 14.0, size) * (1.0 - smoothstep(0.0, 6.0, blur)));
  float area = min(1.0, size * size / (shown * shown) * 1.5);
  float a = (blur > 0.0 ? max(area, 0.12) : max(area, 0.3)) / sqrt(vStretch);
  a *= smoothstep(0.2, 0.7, d) * (1.0 - smoothstep(box * 0.34, box * 0.5, length(p - mid)));
  if (look.z > 1.5) a *= smoothstep(6.0, 14.0, d) * 0.8;
  if (a > 0.004 && underRoof(p, uWind / speed)) a = 0.0;
  vec3 light = uAmbient;
  if (uLampK.x + uLampK.y > 0.001) {
    float up = max(p.y - uGround - 4.5, 0.0) / 3.5;
    light += lampAt(p.xz) * exp(-up * up) * 1.7;
  }
  vCol = vec4(light * 0.92, a);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = a < 0.004 ? 0.0 : (shown + len) * 1.15;
}`;

const FRAGMENT = /* glsl */ `
varying vec4 vShape; varying vec4 vCol; varying float vStretch;
void main() {
  vec2 q = (gl_PointCoord - 0.5) * 2.3;
  // osa letu: napříč je vločka užší, podél protáhlá
  vec2 c = vec2(dot(q, vec2(-vShape.y, vShape.x)) * vStretch, dot(q, vShape.xy));
  float r = length(c), a = atan(c.y, c.x);
  float edge = 0.86 * (1.0 + 0.13 * sin(a * 3.0 + vShape.z) + 0.08 * sin(a * 5.0 + vShape.z * 2.0));
  float body = 1.0 - smoothstep(edge * 0.3, edge, r);
  // hvězdice jen na velkých ostrých vločkách
  body *= mix(1.0, 0.55 + 0.6 * pow(abs(cos(a * 3.0 + vShape.z)), 3.0) + 0.5 * (1.0 - smoothstep(0.0, 0.35, r)), vShape.w);
  float k = clamp(body, 0.0, 1.0) * vCol.a;
  if (k < 0.004) discard;
  gl_FragColor = vec4(vCol.rgb, k);
}`;

/** doba osvitu (s), po kterou se vločka při pohybu protáhne */
const EXPOSURE = 0.02;
/** Podíl posunu kamery za snímek, který padne do osvitu. Skok (teleport, střih) ani stojící čas vločky neprotáhnou. */
export function snowShutter(moved: number, dt: number): number {
  return dt > 0 && dt < 0.5 && moved < 1 + 100 * dt ? Math.min(1, EXPOSURE / dt) : 0;
}

export class UltraSnow {
  readonly points: THREE.Points;
  /** poloha kamery a čas posledního snímku */
  private readonly view = new THREE.Matrix4();
  private readonly eye = new THREE.Vector3();
  private time = 0;
  private readonly uniforms: Record<string, THREE.IUniform>;

  constructor(private scene: THREE.Scene, private weather: Weather) {
    const { uTime, uAhead, uCam, uWind, uDrift, uRoof, uRoofAt, uCabin, uCabinN } = weather.flakes.uniforms;
    this.uniforms = { uTime, uAhead, uCam, uWind, uDrift, uRoof, uRoofAt, uCabin, uCabinN, uHeight: { value: 720 }, uGround: { value: 0 }, uView0: { value: new THREE.Matrix4() }, uShutter: { value: 0 }, uAmbient: { value: new THREE.Color() }, ...lampUniforms };
    this.points = new THREE.Points(flakes(), new THREE.ShaderMaterial({
      name: 'ultra:sníh', uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, fog: false,
    }));
    this.points.name = 'ultra:sníh';
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    this.points.visible = false;
  }

  add(): void { this.scene.add(this.points); }
  remove(): void { this.scene.remove(this.points); }

  /** těsně před kreslením: běžné vločky vystřídají vločky Ultra; vrácená funkce je vrátí. `dark` 0–1 = tma bez soumraku, vločky pak ukáží jen lampy */
  swap(camera: THREE.Camera, sky: THREE.HemisphereLight, ground: number, height: number, dark: number): () => void {
    const plain = this.weather.flakes.points, on = plain.visible;
    this.points.visible = on;
    this.follow(camera);
    if (!on) return () => {};
    plain.visible = false;
    this.points.geometry.setDrawRange(0, Math.round(COUNT * this.weather.flakes.amount));
    this.uniforms.uHeight.value = height;
    this.uniforms.uGround.value = ground;
    (this.uniforms.uAmbient.value as THREE.Color).copy(sky.color).multiplyScalar(0.7).add(TMP.copy(sky.groundColor).multiplyScalar(0.3)).multiplyScalar(sky.intensity * 1.12 / Math.PI * (1 - 0.75 * dark));
    return () => { plain.visible = true; this.points.visible = false; };
  }

  private follow(camera: THREE.Camera): void {
    camera.updateMatrixWorld();
    const u = this.uniforms, now = u.uTime.value as number, eye = TMP_EYE.setFromMatrixPosition(camera.matrixWorld);
    // týž snímek podruhé (dlaždice fotografie)
    if (now === this.time && this.view.equals(camera.matrixWorldInverse)) return;
    u.uShutter.value = snowShutter(eye.distanceTo(this.eye), now - this.time);
    (u.uView0.value as THREE.Matrix4).copy(this.view);
    this.view.copy(camera.matrixWorldInverse);
    this.eye.copy(eye);
    this.time = now;
  }

  dispose(): void {
    this.remove();
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}
const TMP = new THREE.Color(), TMP_EYE = new THREE.Vector3();
