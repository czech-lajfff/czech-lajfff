import { BufferAttribute, BufferGeometry, Points, type Quaternion, ShaderMaterial, Vector3, Vector4 } from 'three';
import type { CarSpec } from './carSpecs';
import { beaconY, rearBeacon, trafficBeacons } from './beacons';

const PLAYER = 4;

/**
 * Záře majáků viditelná i ve dne a zezadu: jeden draw call s nejvýš sedmi body, bez zapnutých majáků žádný.
 * Barva se míchá, nesčítá: součet modré se žlutým lakem nebo oblohou by vyšel bíle.
 */
export class BeaconGlow {
  /** přední levý, přední pravý, zadní levý, zadní pravý maják hráčova vozu a tři středy ramp v provozu */
  readonly lights = [...Array.from({ length: PLAYER }, () => new Vector4(0, 0, 0, 0)), ...trafficBeacons];
  readonly points: Points<BufferGeometry, ShaderMaterial>;
  /** směr dozadu a rozsvícené zadní majáky (bity jako `sides`); zepředu je kryje skříň, záře by přes její hranu visela ve vzduchu */
  private readonly rearward = new Vector3();
  private rearOn = 0;

  constructor() {
    const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(this.lights.length * 3), 3));
    const viewport = new Vector4();
    const material = new ShaderMaterial({
      uniforms: { uBeacon: { value: this.lights }, uHeight: { value: 720 }, uHalo: { value: 1 } },
      transparent: true, depthWrite: false,
      vertexShader: `uniform vec4 uBeacon[${this.lights.length}]; uniform float uHeight;
void main() {
  vec4 b = uBeacon[gl_VertexID], mv = viewMatrix * vec4(b.xyz, 1.0);
  float d = length(mv.xyz);
  // Kousek ke kameře, aby záři nepůlilo vlastní těleso majáku.
  mv.xyz *= 1.0 - min(0.35, 0.5 * d) / d;
  gl_Position = b.w > 0.0 ? projectionMatrix * mv : vec4(0.0, 0.0, 2.0, 1.0);
  gl_PointSize = clamp(2.3 * 0.5 * uHeight * projectionMatrix[1][1] / max(0.1, -mv.z), 5.0, 400.0);
}`,
      fragmentShader: `uniform float uHalo;
void main() {
  float r = 2.0 * length(gl_PointCoord - 0.5);
  if (r > 1.0) discard;
  float edge = 1.0 - r, halo = edge * edge, core = smoothstep(0.24, 0.06, r);
  gl_FragColor = vec4(mix(vec3(0.0, 0.05, 1.2), vec3(0.02, 0.24, 2.2), core), max(uHalo * halo, 0.95 * core));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    });
    this.points = new Points(geometry, material);
    this.points.name = 'beacon-glow';
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.points.onBeforeRender = (renderer, _scene, camera) => {
      EYE.setFromMatrixPosition(camera.matrixWorld);
      for (let i = 2; i < PLAYER; i++) {
        const l = this.lights[i];
        l.w = this.rearOn & (i - 1) && POINT.set(l.x, l.y, l.z).sub(EYE).dot(this.rearward) < 0 ? 1 : 0;
      }
      material.uniforms.uHeight.value = renderer.getCurrentViewport(viewport).w;
      material.uniformsNeedUpdate = true;
    };
  }

  clear(): void {
    this.rearOn = 0;
    for (let i = 0; i < PLAYER; i++) this.lights[i].w = 0;
    this.points.visible = this.lights.some(l => l.w > 0);
  }

  /** Na slunci oko záři kolem majáku skoro nevidí, zůstává samotné světlo; se soumrakem záře roste. */
  setDark(dark: number): void {
    this.points.material.uniforms.uHalo.value = beaconHalo(dark);
  }

  /** `sides`: bit 1 levá strana (+x), bit 2 pravá. */
  set(spec: CarSpec, position: Vector3, rotation: Quaternion, sides: number, ultra = false): void {
    const bar = spec.beacon!, rear = rearBeacon(spec), p = POINT;
    this.rearOn = rear ? sides : 0;
    this.rearward.set(0, 0, -1).applyQuaternion(rotation);
    for (let i = 0; i < PLAYER; i++) {
      const left = i % 2 === 0, back = i > 1, on = !!(sides & (left ? 1 : 2)) && (!back || !!rear);
      const x = back ? rear?.[0] ?? 0 : bar.x * 0.65;
      p.set(left ? x : -x, back ? rear?.[1] ?? 0 : beaconY(spec, ultra), back ? -spec.length / 2 - 0.06 : bar.z).applyQuaternion(rotation).add(position);
      this.lights[i].set(p.x, p.y, p.z, on ? 1 : 0);
    }
    this.points.visible = this.lights.some(l => l.w > 0);
  }
}
const POINT = new Vector3(), EYE = new Vector3();

/** Krytí záře: `dark` 0 = den, 1 = noc. */
export const beaconHalo = (dark: number): number => 0.12 + 0.73 * Math.min(1, Math.max(0, dark));
