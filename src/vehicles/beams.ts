// Světla jedoucích vozidel v noci (#207): kužel tlumených světel na vozovce a záře předních a zadních světel, auta
// provozu, hráčovo vozidlo, tramvaje a autobusy dohromady v jednom aditivním draw callu.
import * as THREE from 'three';
import { GLOW_BLENDING, uHdrScene } from '../render/displaySpace';
import type { CarSpec } from './carSpecs';
import type { ShellLamp } from './ultra/carLamps';
import { lightInFogGLSL } from '../world/fogLight';

/** nejvýš vozidel se světly najednou a dosah od kamery (m) */
export const MAX_BEAMS = 72;
export const BEAM_DIST = 220;
/** kužel: začátek před vozem, konec a poloviční šířky (m) */
const NEAR = 0.4, FAR = 25, W0 = 0.9, W1 = 5.5;
/** Potkávací světla při pravostranném provozu: vpravo ke krajnici svítí dál (FAR), vlevo k protisměru jen sem, a celý kužel
 *  se s dálkou stáčí doprava (podíl poloviční šířky u vozu a na konci). */
const REACH_LEFT = 14, LEAN = [0.1, 0.2] as const;
/** Pás trati, přechody a stopčáry se kreslí přes vozovku posunem po paprsku ke kameře (RoadMeshes.ts); kužel se posouvá
 *  stejně, ale o víc, jinak by pod nimi zmizel. Odpovídá zvednutí o tolik metrů, na obraze se nic neposune. */
export const CONE_LIFT = 0.17;

function geometry(): THREE.InstancedBufferGeometry {
  // kind 0 = kužel na zemi (pás 4 dílků), 1 = záře (position.z = roh světla: −2, −1 vpředu, 1, 2 vzadu)
  const pos: number[] = [], kind: number[] = [], idx: number[] = [];
  for (let i = 0; i <= 4; i++) for (const x of [-1, 1]) { pos.push(x, i / 4, 0); kind.push(0); }
  for (let i = 0; i < 4; i++) { const b = i * 2; idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3); }
  for (const k of [-2, -1, 1, 2]) {
    const b = pos.length / 3;
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(x, y, k); kind.push(1); }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  // Four in-ground strips per vehicle light source, folded into the existing beam draw call.
  for (const source of [3, 4, 5, 6]) {
    const b = pos.length / 3;
    for (const [x, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { pos.push(x, y, source); kind.push(2); }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('kind', new THREE.Float32BufferAttribute(kind, 1));
  g.setIndex(idx);
  for (const name of ['iPos', 'iDim', 'iTail']) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(MAX_BEAMS * 4), 4).setUsage(THREE.DynamicDrawUsage));
  // o kolik leží přední a zadní svítilna před koncem vozu
  g.setAttribute('iInset', new THREE.InstancedBufferAttribute(new Float32Array(MAX_BEAMS * 2), 2).setUsage(THREE.DynamicDrawUsage));
  // výška a sklon jen pro kužel; záře a mokrý odraz berou polohu z iPos a iDim
  g.setAttribute('iCone', new THREE.InstancedBufferAttribute(new Float32Array(MAX_BEAMS * 2), 2).setUsage(THREE.DynamicDrawUsage));
  g.instanceCount = 0;
  return g;
}

/** vozidlo se světly: střed, natočení, délka, rozchod a výška světel, sklon vozovky (dy/ds) vpřed */
export interface BeamSource { x: number; y: number; z: number; h: number; length: number; half: number; /** rozteč zadních světel, když se liší od předních (polovina, m) */ tailHalf?: number; headY: number; tailY: number; slope: number; /** náklon vozu: o kolik stoupá metr délky směrem k přídi, tedy sinus sklonu (výchozí 0) */ rise?: number; /** o kolik leží přední a zadní svítilna před koncem vozu (m) */ inset?: [head: number, tail: number]; brake: boolean; blink?: number; reverse?: boolean; /** jen čelo, nebo jen konec soupravy */ only?: 'head' | 'tail'; /** široké vozidlo (autobus): paprsky vedle sebe osvětlí celý jízdní pruh i kraj vozovky */ wide?: boolean; /** kužel na zemi nahrazují světlomety Ultra (headlights.ts) */ noCone?: boolean; /** plynulá stopa silničních vozidel ve střední kvalitě */ smoothCone?: boolean; /** výška a sklon kuželu, liší-li se od vozu (vypočítá se jen pro světlo, na které zbylo místo) */ cone?: () => readonly [y: number, slope: number] }

/** rozměry světel osobního auta: kotvy z CarSpec, v Ultra svítilny podrobné karoserie (`lamps`) */
export const beamOf = (s: CarSpec, lamps?: { head: ShellLamp; tail: ShellLamp }) => {
  const head = lamps?.head ?? [Math.abs(s.lights.head[0][0]), s.lights.head[0][1], 0], tail = lamps?.tail ?? [Math.abs(s.lights.tail[0][0]), s.lights.tail[0][1], 0];
  return { length: s.length, half: head[0], tailHalf: tail[0], headY: head[1], tailY: tail[1], inset: [head[2], tail[2]] as [number, number] };
};

export class VehicleBeams {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private n = 0;
  private on = { value: 0 };

  constructor() {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uOn: this.on, uWet: { value: 0 }, uHdrScene, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog) },
      fog: true, transparent: true, depthWrite: false, ...GLOW_BLENDING, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      vertexShader: `
attribute float kind; attribute vec4 iPos; attribute vec4 iDim; attribute vec4 iTail; attribute vec2 iInset; attribute vec2 iCone;
uniform float uWet, uHdrScene;
varying vec2 vUv; varying vec3 vCol; varying float vKind; varying float vDepth; varying float vPeak; varying float vWide;
void main() {
  vec2 f = vec2(sin(iPos.w), cos(iPos.w)), r = vec2(f.y, -f.x);
  vec3 wp;
  vKind = kind;
  vPeak = 0.0;
  vWide = float((int(iTail.x) >> 4) & 1);
  if (kind < 0.5) {
    if ((int(iTail.x) & 64) != 0) vKind = -1.0;
    float s = ${NEAR.toFixed(1)} + position.y * ${(FAR - NEAR).toFixed(1)}, w = mix(${W0.toFixed(1)}, ${W1.toFixed(1)}, position.y) * (1.0 + 0.3 * vWide);
    // r míří doleva, pravá strana je záporná
    vec2 p = iPos.xz + f * (iDim.x * 0.5 + s) + r * (position.x - mix(${LEAN[0].toFixed(2)}, ${LEAN[1].toFixed(2)}, position.y)) * w;
    // U plynulého kuželu interpolovat metry, ne poměr k šířce lichoběžníku. Ten se na
    // úhlopříčce každého dílku láme a z rovné stopy dělá esíčko.
    if (vKind < -0.5) {
      w = 1.65 + 0.3 * vWide + 0.235 * s;
      p = iPos.xz + f * (iDim.x * 0.5 + s) + r * (position.x * w - 0.045 * s);
    }
    wp = vec3(p.x, iCone.x + 0.12 + iCone.y * (iDim.x * 0.5 + s), p.y);
    vUv = vKind < -0.5 ? vec2(position.x * w, s) : position.xy;
    vCol = (int(iTail.x) & 32) != 0 ? vec3(0.0) : vec3(1.0, 0.93, 0.78) * iTail.z;
  } else if (kind < 1.5) {
    float front = step(position.z, 0.0), side = abs(position.z) > 1.5 ? -1.0 : 1.0, inset = mix(iInset.y, iInset.x, front), l = iDim.x * 0.5 + 0.02 - inset;
    vec2 p = iPos.xz + f * mix(-l, l, front) + r * side * iDim.y * mix(iTail.w, 1.0, front);
    vec3 c = vec3(p.x, iPos.y + mix(iDim.w, iDim.z, front), p.y);
    vec3 to = cameraPosition - c;
    float d = length(to), face = dot(normalize(to.xz), f) * mix(-1.0, 1.0, front);
    int flags = int(iTail.x);
    float brake = float(flags & 1);
    float size = mix(0.45 + 0.35 * brake, 0.8, front) * (1.0 + d / 90.0) * smoothstep(0.0, 0.35, face) * mix(step(0.01, iTail.w), iTail.z, front);
    vec3 cx = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), cy = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    wp = c + (cx * position.x + cy * position.y) * size + to / max(d, 0.1) * (0.15 + inset);
    vUv = position.xy;
    vCol = mix(vec3(1.0, 0.07, 0.04) * (0.5 + 0.7 * brake), vec3(1.0, 0.92, 0.76), front);
    if (front < 0.5 && (flags & 8) != 0) vCol = vec3(0.9, 0.86, 0.78);
    if ((side > 0.0 && (flags & 2) != 0) || (side < 0.0 && (flags & 4) != 0)) vCol = vec3(1., 0.35, 0.02);
  } else {
    int source = int(position.z + 0.5);
    bool front = source < 5;
    float side = (source == 3 || source == 5) ? -1.0 : 1.0;
    float along = front ? iDim.x * 0.5 + 0.12 : -iDim.x * 0.5 - 0.12;
    vec2 forward = vec2(sin(iPos.w), cos(iPos.w)), right = vec2(forward.y, -forward.x);
    vec2 origin = iPos.xz + forward * along + right * side * iDim.y * (front ? 1.0 : iTail.w);
    vec2 toEye = normalize(cameraPosition.xz - origin), across = vec2(-toEye.y, toEye.x);
    float streak = mix(2.5, 8.5, uWet);
    vec2 p = origin + toEye * position.y * streak + across * position.x * mix(0.06, 0.3, uWet);
    wp = vec3(p.x, iPos.y + 0.08 + iTail.y * along, p.y);
    vUv = position.xy;
    vCol = front ? vec3(1.0, 0.88, 0.62) * iTail.z : vec3(0.82, 0.045, 0.02) * step(0.01, iTail.w);
    if (uHdrScene > 0.5) {
      // Ultra: obraz světla kreslí MIRROR_FRAGMENT, zrna mokrého asfaltu ho protáhnou k divákovi. Pruh je nejsilnější tam, kde se
      // světlo zrcadlí (podle výšky světla a oka), a ke kameře do 6 m zmizí. Světlo odvrácené od kamery
      // a spojený konec vozu soupravy se v mokru neodráží.
      float reach = length(cameraPosition.xz - origin), lamp = front ? iDim.z : iDim.w;
      // výška oka nad rovinou vozovky, ne nad autem; sklon je změřený jen kolem vozu, proto nejvýš 30 m
      float eye = cameraPosition.y - iPos.y - iTail.y * (along + dot(toEye, forward) * min(reach, 30.0));
      float spot = min(12.0, reach * lamp / (lamp + max(0.3, eye))), run = min(0.95 * reach, spot + min(1.6 * spot, 6.0)), s = position.y * run;
      p = origin + toEye * s + across * position.x * 0.32;
      wp = vec3(p.x, iPos.y + 0.08 + iTail.y * (along + dot(toEye, forward) * s), p.y);
      vPeak = spot / max(run, 0.01);
      vCol *= smoothstep(0.0, 0.4, dot(toEye, forward) * (front ? 1.0 : -1.0)) * (1.0 - 0.6 * smoothstep(25.0, 90.0, reach));
    }
  }
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  if (kind < 0.5) {
    float dist = length(mv.xyz);
    vec3 ray = mv.xyz / dist;
    float down = max(abs(dot(ray, viewMatrix[1].xyz)), 0.02);
    mv.xyz -= ray * min(${CONE_LIFT.toFixed(2)} / down, 0.25 * dist);
  }
  vDepth = -mv.z;
  // Pruh v Ultra leží na rovině proložené sklonem pod vozem a vozovka se od ní dál liší i o decimetr. Blíž ke kameře po paprsku
  // zůstane na obrazovce na stejném místě a zem ho nezakryje.
  if (kind > 1.5 && uHdrScene > 0.5) mv.xyz *= 1.0 - min(0.08, 1.2 / max(vDepth, 0.1));
  gl_Position = projectionMatrix * mv;
}`,
      fragmentShader: `
uniform float uOn; uniform float uWet, uHdrScene; uniform float fogNear; uniform float fogFar;
varying vec2 vUv; varying vec3 vCol; varying float vKind; varying float vDepth; varying float vPeak; varying float vWide;
void main() {
  float a;
  if (vKind < 0.5) {
    if (vKind < -0.5) {
      // Plochý střed a měkká krajnice. V osmi metrech má stopa při polovičním jasu šířku pěti metrů.
      float s = vUv.y, x = vUv.x / (1.65 + 0.3 * vWide + 0.235 * s);
      float reach = mix(${FAR.toFixed(1)}, ${REACH_LEFT.toFixed(1)}, smoothstep(-0.65, 0.65, x));
      a = 0.19 * smoothstep(0.4, 4.0, s) * (1.0 - smoothstep(4.0, reach, s)) * (1.0 - smoothstep(0.42, 1.0, abs(x)));
    } else {
      float x = vUv.x, s = vUv.y * ${(FAR - NEAR).toFixed(1)}, t = min(s / mix(${FAR.toFixed(1)}, ${REACH_LEFT.toFixed(1)}, smoothstep(-0.1, 0.6, x)), 1.0);
      float apart = mix(0.28 * (1.0 - t), 0.42, vWide), l = x + apart, q = x - apart;
      a = (exp(-l * l * 5.0) + exp(-q * q * 5.0)) * smoothstep(0.0, 2.0, s) * pow(1.0 - t, 1.6) * (1.0 - smoothstep(0.75, 1.0, abs(x))) * mix(0.34, 0.44, vWide);
    }
  } else if (vKind < 1.5) {
    // Záře se k laku jen přičítá: široké halo bílých světel by na červeném čele vypadalo červeně, proto mají větší jádro a slabší halo.
    float d2 = dot(vUv, vUv), white = step(0.5, vCol.b);
    a = exp(-d2 * 9.0) * mix(0.45, 0.16, white) + exp(-d2 * mix(60.0, 28.0, white)) * mix(0.8, 1.6, white); a *= 1.0 - smoothstep(0.7, 1.0, d2);
  }
  else if (uHdrScene > 0.5) a = exp(-vUv.x * vUv.x * 4.0) * (1.0 - smoothstep(0.5, 1.0, abs(vUv.x))) * smoothstep(0.55, 1.0, vUv.y / vPeak) * (1.0 - smoothstep(vPeak, 1.0, vUv.y)) * uWet * uWet * 0.3;
  else a = exp(-vUv.x * vUv.x * 3.2) * (1.0 - smoothstep(0.35, 1.0, vUv.y)) * uWet * uWet * 0.3;
  a *= uOn * ${lightInFogGLSL('vDepth', 0.15)};
  if (a < 0.002) discard;
  gl_FragColor = vec4(vCol * a, 1.0);
  #include <display_color>
}`,
    });
    this.mesh = new THREE.Mesh(geometry(), mat);
    this.mesh.name = 'vehicle-beams';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
  }

  /** začátek snímku; `night` = míra tmy 0–1 (vehicleLights) */
  begin(night: number, wet = 0): void {
    this.n = 0;
    this.on.value = THREE.MathUtils.smoothstep(night, 0.2, 0.6);
    (this.mesh.material.uniforms.uWet as THREE.IUniform<number>).value = THREE.MathUtils.clamp(wet, 0, 1);
  }

  /** síla světel 0–1 podle tmy */
  get strength(): number { return this.on.value; }
  get lit(): boolean { return this.on.value > 0.01; }

  add(b: BeamSource): boolean {
    if (!this.lit || this.n >= MAX_BEAMS) return false;
    const g = this.mesh.geometry, i = this.n++;
    (g.attributes.iPos as THREE.InstancedBufferAttribute).setXYZW(i, b.x, b.y, b.z, b.h);
    (g.attributes.iDim as THREE.InstancedBufferAttribute).setXYZW(i, b.length, b.half, b.headY + (b.rise ?? 0) * b.length / 2, b.tailY - (b.rise ?? 0) * b.length / 2);
    (g.attributes.iTail as THREE.InstancedBufferAttribute).setXYZW(i, Number(b.brake) + (b.blink === 1 ? 2 : b.blink === -1 ? 4 : 0) + (b.reverse ? 8 : 0) + (b.wide ? 16 : 0) + (b.noCone ? 32 : 0) + (b.smoothCone ? 64 : 0), b.slope, b.only === 'tail' ? 0 : 1, b.only === 'head' ? 0 : (b.tailHalf ?? b.half) / b.half);
    (g.attributes.iInset as THREE.InstancedBufferAttribute).setXY(i, b.inset?.[0] ?? 0, b.inset?.[1] ?? 0);
    const [coneY, coneSlope] = b.cone?.() ?? [b.y, b.slope];
    (g.attributes.iCone as THREE.InstancedBufferAttribute).setXY(i, coneY, coneSlope);
    return true;
  }

  end(): void {
    const g = this.mesh.geometry;
    this.mesh.visible = this.n > 0;
    if (!this.n && !g.instanceCount) return;
    g.instanceCount = this.n;
    for (const k of ['iPos', 'iDim', 'iTail', 'iInset', 'iCone']) { const a = g.attributes[k] as THREE.InstancedBufferAttribute; a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true; }
  }
}
