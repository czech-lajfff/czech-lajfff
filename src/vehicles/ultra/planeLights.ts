// Světla letadla Ultra zvenku: záře pozičních světel, rudý maják na kýlovce a bílé záblesky na koncích křídla.
// Svítilny samy jsou v modelu (lightPlane.ts); z dálky by ale byly menší než bod obrazu, proto je kreslí jeden
// aditivní draw call obdélníků otočených ke kameře. Počátek a osy jsou letadla: +x vlevo, +z vpřed.
import { lightInFogGLSL } from '../../world/fogLight';
import * as THREE from 'three';

/** od této tmy (0–1) svítí poziční světla a kabina; pilot je zapíná dřív než řidiči světlomety */
export const PLANE_DUSK = 0.08;
/** světlo v kabině: pilota nesmí v noci oslnit, zvenku má být za okny vidět */
export const PLANE_CABIN = { pilot: 0.1, outside: 0.4 } as const;

type V3 = readonly [number, number, number];
/** `arc` = výseč vodorovně (rad od přídě, + vlevo), ve které je světlo vidět naplno; mimo ni prosvítá jen kryt */
export interface PlaneLight { at: V3; color: V3; size: number; flash: 0 | 1 | 2; arc?: readonly [number, number] }
const SIDE = 110 / 180 * Math.PI;
export const PLANE_LIGHTS: readonly PlaneLight[] = [
  { at: [5.02, 2.33, 1.02], color: [1, 0.04, 0.03], size: 0.38, flash: 0, arc: [0, SIDE] },
  { at: [-5.02, 2.33, 1.02], color: [0.04, 1, 0.3], size: 0.38, flash: 0, arc: [-SIDE, 0] },
  { at: [0, 1.86, -3.95], color: [1, 0.95, 0.85], size: 0.34, flash: 0, arc: [SIDE, 2 * Math.PI - SIDE] },
  { at: [0, 3.1, -3.6], color: [1, 0.05, 0.03], size: 0.6, flash: 1 },
  { at: [5.02, 2.33, 0.92], color: [0.9, 0.95, 1], size: 0.75, flash: 2 },
  { at: [-5.02, 2.33, 0.92], color: [0.9, 0.95, 1], size: 0.75, flash: 2 },
];

const ramp = (t: number, a: number, b: number) => THREE.MathUtils.smoothstep(t, a, b);
/** rudý maják: měkký pulz zhruba 55krát za minutu */
export function beaconLevel(time: number): number { const t = time % 1.1; return ramp(t, 0, 0.07) * (1 - ramp(t, 0.12, 0.36)); }
/** záblesková světla na křídle: dvojitý záblesk jednou za 1,3 s */
export function strobeLevel(time: number): number { const t = (time + 0.6) % 1.3; return t < 0.055 || (t > 0.15 && t < 0.205) ? 1 : 0; }

function geometry(): THREE.BufferGeometry {
  const pos: number[] = [], at: number[] = [], col: number[] = [], look: number[] = [], idx: number[] = [];
  PLANE_LIGHTS.forEach((l, i) => {
    const [a, b] = l.arc ?? [0, 2 * Math.PI];
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(x, y, l.size); at.push(...l.at); col.push(...l.color); look.push((a + b) / 2, (b - a) / 2, l.flash); }
    idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aAt', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aLook', new THREE.Float32BufferAttribute(look, 3));
  g.setIndex(idx); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 2, -1), 7);
  return g;
}

export class PlaneLights {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private time = 0;
  /** x = poziční světla, y = maják, z = záblesky */
  private readonly on = { value: new THREE.Vector3() };

  constructor() {
    this.mesh = new THREE.Mesh(geometry(), new THREE.ShaderMaterial({
      uniforms: { uOn: this.on, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog) },
      fog: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `
attribute vec3 aAt; attribute vec3 aCol; attribute vec3 aLook;
uniform vec3 uOn;
varying vec2 vUv; varying vec3 vCol; varying float vDepth;
void main() {
  vec3 c = (modelMatrix * vec4(aAt, 1.0)).xyz, to = cameraPosition - c;
  float d = length(to), k = length(modelMatrix[0].xyz);
  // vodorovný směr ke kameře v osách letadla
  float side = dot(to, modelMatrix[0].xyz), ahead = dot(to, modelMatrix[2].xyz), off = atan(side, ahead) - aLook.x;
  off = abs(off - 6.2831853 * floor(off / 6.2831853 + 0.5));
  float seen = aLook.y > 3.1 ? 1.0 : mix(0.3, 1.0, 1.0 - smoothstep(aLook.y - 0.1, aLook.y + 0.1, off));
  float power = aLook.z < 0.5 ? uOn.x * seen : aLook.z < 1.5 ? uOn.y : uOn.z;
  // z dálky aspoň pár bodů obrazu, záblesky větší, aby nezapadly mezi svítící okna
  float size = power > 0.001 ? max(position.z * k, d * (aLook.z > 1.5 ? 0.018 : 0.012)) : 0.0;
  vec3 cx = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), cy = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec4 mv = viewMatrix * vec4(c + (cx * position.x + cy * position.y) * size + to / max(d, 0.1) * min(0.15 * k, d * 0.3), 1.0);
  vUv = position.xy; vCol = aCol * power; vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`,
      fragmentShader: `
uniform float fogNear; uniform float fogFar;
varying vec2 vUv; varying vec3 vCol; varying float vDepth;
void main() {
  float d2 = dot(vUv, vUv), core = exp(-d2 * 70.0), a = (exp(-d2 * 9.0) * 0.4 + core * 1.4) * (1.0 - smoothstep(0.7, 1.0, d2));
  a *= ${lightInFogGLSL('vDepth', 0.15)};
  if (a * max(vCol.r, max(vCol.g, vCol.b)) < 0.002) discard;
  gl_FragColor = vec4((vCol + core * 0.35 * max(vCol.r, max(vCol.g, vCol.b))) * a, 1.0);
  #include <display_color>
}`,
    }));
    this.mesh.name = 'plane:lights'; this.mesh.renderOrder = 3; this.mesh.visible = false;
  }

  /** `night` = tma 0–1; maják a záblesky běží s motorem i ve dne, jen je na slunci sotva vidět */
  update(running: boolean, night: number, dt: number): void {
    this.time += dt;
    const day = 0.3 + 0.7 * ramp(night, 0, 0.4);
    this.on.value.set(night >= PLANE_DUSK ? 0.55 + 0.45 * ramp(night, PLANE_DUSK, 0.4) : 0, beaconLevel(this.time) * day, strobeLevel(this.time) * day);
    this.mesh.visible = running;
  }

  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
