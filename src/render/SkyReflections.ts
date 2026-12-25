// Mapa odlesků okolí pro Ultra (docs/ULTRA.md): obloha podle denní doby a počasí, pod ní pás domů, zem a v noci
// lampy. Z ní berou odlesky lak, sklo, kov a mokrá zem. Snímá se jen z malé náhradní scény, město se znovu nekreslí.
import * as THREE from 'three';
import type { Sky } from '../world/Environment';
import { uHdrScene, uPaneRough } from './displaySpace';

const SIZE = 256;
/** jak často se smí mapa obnovit (ms); obloha se mění pomalu */
const MIN_INTERVAL = 4000;
/** domy v ulici sahají asi do 16° nad obzor, výšky se střídají, aby odraz nebyl rovný pás */
const RING_RADIUS = 30, RING_SEGMENTS = 40;
/** lampy v ulici kolem dokola a několik těsně nad vozem: jen ty se zrcadlí v kapotě a střeše */
const LAMPS = 14, NEAR_LAMPS = 5;
const SKY_SATURATION = 0.55;

const FACADE = new THREE.Color(0.5, 0.43, 0.34), GROUND = new THREE.Color(0.2, 0.19, 0.18);
const SNOW = new THREE.Color(0.8, 0.82, 0.86);

/** zaokrouhlený otisk oblohy: obnoví se jen při viditelné změně */
export function skySignature(values: readonly number[]): string {
  return values.map((v) => Math.round(v * 40)).join(',');
}

/** výška domu v poli i: pravidelná, ale nesouměrná řada 4,5–10 m ve vzdálenosti 30 m */
const houseHeight = (i: number): number => 4.5 + 5.5 * Math.abs(Math.sin(i * 2.4) * Math.cos(i * 0.7));

/** rozsvícená okna v pásu domů: úhel, výška, jas */
export function litWindows(): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < RING_SEGMENTS; i++) for (let row = 0; row * 2.1 + 1.4 < houseHeight(i) - 0.6; row++) for (let k = 0; k < 2; k++) {
    const r = Math.abs(Math.sin(i * 12.9 + row * 78.2 + k * 37.7) * 43758.5) % 1;
    // výlohy v přízemí svítí skoro všechny, v patrech necelá polovina oken
    if (r < (row ? 0.42 : 0.75)) out.push([(i + 0.3 + 0.4 * k) / RING_SEGMENTS * Math.PI * 2, row * 2.1 + 0.9, row ? 0.6 + r : 1.2]);
  }
  return out;
}

function ringGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], index: number[] = [];
  for (let i = 0; i < RING_SEGMENTS; i++) {
    const a = (i / RING_SEGMENTS) * Math.PI * 2, b = ((i + 1) / RING_SEGMENTS) * Math.PI * 2;
    const h = houseHeight(i), n = pos.length / 3;
    for (const [t, y] of [[a, -2], [b, -2], [b, h], [a, h]]) pos.push(Math.sin(t) * RING_RADIUS, y, Math.cos(t) * RING_RADIUS);
    index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  return g;
}

export interface ReflectionState { night: number; lamps: number; sunVisible: number; height: number; /** sníh na zemi 0–1 */ snow?: number }

export class SkyReflections {
  /** textura pro `scene.environment`; při obnovení zůstává stejná, programy materiálů se proto nemění */
  readonly texture: THREE.Texture;
  /** počet obnovení (testy a ladění) */
  updates = 0;

  private readonly scene = new THREE.Scene();
  private readonly cube = new THREE.WebGLCubeRenderTarget(SIZE, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  private readonly camera = new THREE.CubeCamera(0.5, 5000, this.cube);
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly target: THREE.WebGLCubeRenderTarget;
  private readonly ring = new THREE.Mesh(ringGeometry(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  private readonly ground = new THREE.Mesh(new THREE.CircleGeometry(200, 24), new THREE.MeshBasicMaterial());
  private readonly lamps: THREE.InstancedMesh;
  private readonly windows: THREE.InstancedMesh;
  private readonly domeMaterial: THREE.ShaderMaterial;
  private signature = '';
  private at = -Infinity;
  private readonly light = new THREE.Color();
  private readonly sunColor = new THREE.Color();
  private readonly groundTint = new THREE.Color();

  constructor(private renderer: THREE.WebGLRenderer, private sky: Sky) {
    // stejná geometrie, shader i uniformy jako obloha hry, jen méně sytá: v ulici se modrá mísí se světlem domů
    // a čistý zenit by skla a asfalt obarvil do inkoustova
    const source = sky.dome.material as THREE.ShaderMaterial;
    this.domeMaterial = new THREE.ShaderMaterial({
      defines: { ULTRA_SKY: 1 }, uniforms: source.uniforms, vertexShader: source.vertexShader, side: source.side, depthWrite: false, fog: false,
      fragmentShader: source.fragmentShader.replace('#include <colorspace_fragment>',
        `gl_FragColor.rgb = mix(vec3(dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722))), gl_FragColor.rgb, ${SKY_SATURATION});`),
    });
    const dome = new THREE.Mesh(sky.dome.geometry, this.domeMaterial);
    dome.frustumCulled = false;
    dome.renderOrder = 2;
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -1.6;
    this.lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.42, 8, 6), new THREE.MeshBasicMaterial(), LAMPS + NEAR_LAMPS);
    const m = new THREE.Matrix4();
    for (let i = 0; i < LAMPS; i++) {
      const a = (i / LAMPS) * Math.PI * 2 + 0.25 * Math.sin(i * 5.1), r = 13 + 9 * Math.abs(Math.sin(i * 1.9));
      this.lamps.setMatrixAt(i, m.makeTranslation(Math.sin(a) * r, 3.2, Math.cos(a) * r));
    }
    for (let i = 0; i < NEAR_LAMPS; i++) {
      const a = (i / NEAR_LAMPS) * Math.PI * 2 + 0.7;
      this.lamps.setMatrixAt(LAMPS + i, m.makeScale(0.6, 0.6, 0.6).setPosition(Math.sin(a) * 5, 5.6, Math.cos(a) * 5));
    }
    this.lamps.frustumCulled = false;
    const lit = litWindows(), turn = new THREE.Object3D(), warm = new THREE.Color();
    this.windows = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.5, 1.3), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), lit.length);
    lit.forEach(([a, y, k], i) => {
      turn.position.set(Math.sin(a) * (RING_RADIUS - 1), y, Math.cos(a) * (RING_RADIUS - 1));
      turn.lookAt(0, y, 0); turn.updateMatrix();
      this.windows.setMatrixAt(i, turn.matrix);
      this.windows.setColorAt(i, warm.setRGB(k, k * (0.72 + 0.1 * Math.sin(i * 4.1)), k * (0.42 + 0.18 * Math.sin(i * 4.1))));
    });
    this.windows.frustumCulled = false;
    this.scene.add(dome, this.ring, this.ground, this.lamps, this.windows);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.capture({ night: sky.night, lamps: 0, sunVisible: 1, height: 0 });
    this.target = this.pmrem.fromCubemap(this.cube.texture) as THREE.WebGLCubeRenderTarget;
    this.texture = this.target.texture;
    this.texture.name = 'ultra:odlesky';
  }

  /** z prvního snímku po změně oblohy; vrací true, když se mapa obnovila */
  update(state: ReflectionState, now = performance.now()): boolean {
    if (now - this.at < MIN_INTERVAL) return false;
    const u = this.sky.skyUniforms, color = (k: string) => (u[k].value as THREE.Color).toArray();
    const signature = skySignature([...color('uTop'), ...color('uHorizon'), ...color('uCloudLit'), ...this.sky.sunDir.toArray(),
      u.uCover.value as number, u.uHaze.value as number, u.uGlowK.value as number, state.lamps, state.sunVisible, state.height > 45 ? 1 : 0, state.snow ?? 0, u.uBlue.value as number, u.uCityGlow.value as number, u.uDeepClouds.value as number]);
    if (signature === this.signature) return false;
    this.signature = signature;
    this.at = now;
    this.capture(state);
    this.pmrem.fromCubemap(this.cube.texture, this.target);
    this.updates++;
    return true;
  }

  private capture(state: ReflectionState): void {
    const { sky, renderer } = this, sun = sky.skyUniforms.uSunCol.value as THREE.Color;
    // jas domů a země z okolního světla a části přímého (půlka průčelí je na slunci), Lambert jako v materiálech
    const direct = sky.sun.intensity * state.sunVisible;
    this.light.copy(sky.hemi.color).multiplyScalar(sky.hemi.intensity / Math.PI);
    const glow = 0.05 * state.lamps;
    const facade = this.ring.material.color.copy(sky.sun.color).multiplyScalar(direct * 0.3 / Math.PI).add(this.light).multiply(FACADE);
    facade.r += glow; facade.g += glow * 0.72; facade.b += glow * 0.42;
    const ground = this.ground.material.color.copy(sky.sun.color).multiplyScalar(direct * Math.max(0, sky.lightDir.y) / Math.PI).add(this.light).multiply(this.groundTint.copy(GROUND).lerp(SNOW, 0.8 * (state.snow ?? 0)));
    ground.r += glow * 0.6; ground.g += glow * 0.42; ground.b += glow * 0.24;
    (this.lamps.material as THREE.MeshBasicMaterial).color.setRGB(16, 11, 6).multiplyScalar(state.lamps);
    this.lamps.visible = state.lamps > 0.02;
    uPaneRough.value = 0.42 * Math.min(1, state.lamps * 8);
    (this.windows.material as THREE.MeshBasicMaterial).color.setScalar(2.6 * state.lamps);
    // vysoko nad střechami (vyhlídka, letadlo) domy kolem dokola nestojí
    this.ring.visible = state.height <= 45;
    this.windows.visible = this.ring.visible && this.lamps.visible;
    // Slunce má odlesk už z přímého světla, v mapě by ho hrubé povrchy rozmazaly a zdvojily.
    this.sunColor.copy(sun);
    sun.setRGB(0, 0, 0);
    const previous = renderer.getRenderTarget(), hdr = uHdrScene.value;
    uHdrScene.value = 1;
    try { this.camera.update(renderer, this.scene); } finally {
      uHdrScene.value = hdr;
      sun.copy(this.sunColor);
      renderer.setRenderTarget(previous);
    }
  }

  dispose(): void {
    this.cube.dispose();
    this.target.dispose();
    this.pmrem.dispose();
    for (const m of [this.ring, this.ground, this.lamps, this.windows]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
    this.lamps.dispose();
    this.windows.dispose();
    this.domeMaterial.dispose();
  }
}
