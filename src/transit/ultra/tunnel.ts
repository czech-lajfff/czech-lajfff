// Jízda tunelem metra v Ultra: tma s řídkými svítidly na stěně a odraz osvětleného vozu ve skle oken.
// Stěny ani svítidla nepřidávají světla do scény, světlo svítidel počítá shader (docs/ULTRA.md).
import * as THREE from 'three';

/** svítidla na stěnách tubusu: střídavě vlevo a vpravo, na jedné straně tedy po dvojnásobku kroku */
export const TUNNEL_LAMPS = { step: 11, x: 3.08, y: 2.2, from: 5 } as const;
export interface TunnelLamp { x: number; y: number; z: number }
/** `z0` > `z1`: jede se k zápornému z */
export function tunnelLamps(z0: number, z1: number): TunnelLamp[] {
  const out: TunnelLamp[] = [];
  for (let i = 0, z = z0 - TUNNEL_LAMPS.from; z > z1 + TUNNEL_LAMPS.from; i++, z -= TUNNEL_LAMPS.step) out.push({ x: i % 2 ? TUNNEL_LAMPS.x : -TUNNEL_LAMPS.x, y: TUNNEL_LAMPS.y, z });
  return out;
}

/** díly tubusu, které v Ultra dostanou společný tmavý povrch, a jejich základní barva */
const DARK_PARTS: readonly [string, string][] = [['metro-tunnel-lining', '#6d6a64'], ['metro-cut-cover-sections', '#625f5a'], ['metro-cable-tray', '#3a3d3f'], ['metro-service-cables', '#24272a']];
/** v `metro-tunnel-lights` jsou stropní světla stanic až na konci */
const STATION_LIGHTS = 12;
/** běžná světla scény jsou pro podrobný vůz a halu s vlastním světlem příliš silná */
const LIGHT = { point: 0.24, sky: 1.08 } as const;

const f = (v: number) => v.toFixed(3);

function wallMaterial(color: string, z0: number, count: number): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }), { x, y, step, from } = TUNNEL_LAMPS;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uLamps = { value: new THREE.Vector2(z0 - from, count) };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTube;')
      .replace('#include <project_vertex>', `#include <project_vertex>
  vec4 tube = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  tube = instanceMatrix * tube;
#endif
  vTube = (modelMatrix * tube).xyz;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vTube; uniform vec2 uLamps;
float tubeHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float tubeNoise(vec2 p) { vec2 i = floor(p), q = fract(p); q = q * q * (3.0 - 2.0 * q); return mix(mix(tubeHash(i), tubeHash(i + vec2(1.0, 0.0)), q.x), mix(tubeHash(i + vec2(0.0, 1.0)), tubeHash(i + 1.0), q.x), q.y); }`)
      .replace('#include <color_fragment>', `
  vec3 n = normalize(cross(dFdx(vTube), dFdy(vTube)));
  if (dot(n, cameraPosition - vTube) < 0.0) n = -n;
  // prstence ostění po 1,5 m, zatékání a prach
  float ring = abs(fract(vTube.z / 1.5 + 0.5) - 0.5), wide = fwidth(vTube.z / 1.5);
  float grime = 0.62 + 0.38 * tubeNoise(vec2(vTube.z * 0.55, vTube.y * 1.6)) - 0.22 * tubeNoise(vec2(vTube.z * 5.0, vTube.y * 0.7)) * smoothstep(0.4, 3.0, vTube.y);
  diffuseColor.rgb *= grime * (1.0 - 0.5 * (1.0 - smoothstep(0.02, 0.02 + wide, ring)) * min(1.0, 0.04 / max(wide, 1e-4)));
  float near = floor((uLamps.x - vTube.z) / ${f(step)} + 0.5), lit = 0.0;
  for (float k = -2.0; k <= 2.0; k += 1.0) {
    float i = near + k; if (i < 0.0 || i >= uLamps.y) continue;
    vec3 l = vec3(mod(i, 2.0) > 0.5 ? ${f(x - 0.12)} : ${f(0.12 - x)}, ${f(y)}, uLamps.x - i * ${f(step)}) - vTube;
    float d2 = dot(l, l); lit += (0.15 + 0.85 * max(dot(n, l) / sqrt(d2), 0.0)) / (d2 + 0.35);
  }
  // okny vozu dopadá na ostění slabé světlo
  diffuseColor.rgb *= vec3(1.0, 0.87, 0.66) * lit * 0.95 + vec3(0.045, 0.047, 0.05);`);
  };
  m.customProgramCacheKey = () => 'ultra-metro-tube';
  return m;
}

/** Jednou za jízdu upraví společné díly scény z `Metro.ts`; ostatní úrovně je mají beze změny. */
export function darkTunnel(scene: THREE.Scene): void {
  if (scene.userData.ultraTunnel) return;
  scene.userData.ultraTunnel = true;
  const lining = scene.getObjectByName('metro-tunnel-lining') as THREE.Mesh | undefined;
  if (!lining) return;
  const box = new THREE.Box3().setFromObject(lining), lamps = tunnelLamps(box.max.z, box.min.z), m = new THREE.Matrix4();
  // světla tubusu nahrazuje shader; ve voze by střídavě přepálila cestující
  const lights: THREE.Light[] = [];
  scene.traverse((o) => { if (o instanceof THREE.Light) lights.push(o); });
  for (const l of lights) if (l.name === 'metro-tunnel-light') scene.remove(l); else l.intensity *= l instanceof THREE.PointLight ? LIGHT.point : LIGHT.sky;
  scene.background = new THREE.Color('#030303');
  // kabely a lávka patří jen do tubusu, do haly by čněly nad nástupiště
  for (const name of ['metro-cable-tray', 'metro-service-cables']) {
    const o = scene.getObjectByName(name);
    if (!(o instanceof THREE.InstancedMesh)) continue;
    o.computeBoundingBox();
    const size = o.boundingBox!.max.z - o.boundingBox!.min.z, k = new THREE.Vector3(1, 1, (box.max.z - box.min.z) / size);
    for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); m.scale(k); o.setMatrixAt(i, m); }
    o.instanceMatrix.needsUpdate = true; o.boundingBox = o.boundingSphere = null;
  }
  for (const [name, color] of DARK_PARTS) {
    const o = scene.getObjectByName(name);
    if (!(o instanceof THREE.Mesh)) continue;
    // materiál kabelů a lávky mají i jiné díly, uvolní se s nimi po jízdě
    const old = o.material as THREE.Material;
    o.material = wallMaterial(color, box.max.z, lamps.length);
    if (o.name === 'metro-tunnel-lining' || o.name === 'metro-cut-cover-sections') old.dispose();
  }
  const ceiling = scene.getObjectByName('metro-tunnel-lights');
  if (ceiling instanceof THREE.InstancedMesh) {
    m.makeScale(0, 0, 0);
    for (let i = 0; i < ceiling.count - STATION_LIGHTS; i++) ceiling.setMatrixAt(i, m);
    ceiling.instanceMatrix.needsUpdate = true;
  }
  const wall = scene.getObjectByName('metro-tunnel-wall-lights');
  if (wall instanceof THREE.InstancedMesh) {
    const n = Math.min(wall.count, lamps.length);
    for (let i = 0; i < n; i++) wall.setMatrixAt(i, m.makeScale(0.1, 0.13, 0.62).setPosition(lamps[i].x, lamps[i].y, lamps[i].z));
    wall.count = n; wall.instanceMatrix.needsUpdate = true; wall.boundingSphere = null;
  }
}

/** vrstva, kterou vidí jen kamera odrazu */
const MIRROR_LAYER = 6;
/** kdy se odraz překreslí (s od začátku jízdy): cestující se během první vteřiny dočtou v podrobné verzi */
const MIRROR_AT = [0, 0.5, 1.2, 2.4] as const;
/** Rozostření odrazu. Obraz se k tunelu přičítá, takže tmavé vlasy v něm nejsou vidět a z ostré hlavy by zbyl jen obličej. */
const REFLECTION_BLUR = 0.022;

/**
 * Odraz osvětleného vozu v oknech na straně, kam cestující hledí. Kamera se vůči vozu nehýbe, takže stačí zrcadlový
 * obraz vozu několikrát za jízdu; za okny ho pak kreslí jedna plocha (jeden draw call).
 */
export class WindowReflection {
  private readonly target = new THREE.WebGLRenderTarget(960, 540, { type: THREE.HalfFloatType });
  private readonly eye = new THREE.PerspectiveCamera();
  private readonly pane: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private taken = 0;

  constructor(private readonly scene: THREE.Scene, private readonly carriage: THREE.Object3D, private readonly side: 1 | -1, private readonly x = 1.385) {
    const geometry = new THREE.PlaneGeometry(18, 1.3);
    geometry.rotateY(-side * Math.PI / 2); geometry.translate(side * x, 1.4, 0);
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { tCabin: { value: this.target.texture }, uMirror: { value: new THREE.Matrix4() } },
      vertexShader: 'uniform mat4 uMirror; varying vec4 vCabin; varying vec3 vRay;\nvoid main() { vCabin = uMirror * vec4(position, 1.0); vec4 w = modelMatrix * vec4(position, 1.0); vRay = w.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * w; }',
      // rozostřený obraz, u šikmého pohledu silnější
      fragmentShader: `uniform sampler2D tCabin; varying vec4 vCabin; varying vec3 vRay;
void main() {
  vec2 uv = vCabin.xy / vCabin.w;
  float graze = 1.0 - abs(normalize(vRay).x), fresnel = 0.075 + 0.6 * graze * graze * graze * graze;
  vec3 c = min(texture2D(tCabin, uv).rgb, vec3(2.0));
  // spirála 12 vzorků po zlatém úhlu; poloměr v podílu výšky obrazu, vodorovně o poměr stran 16 : 9 menší
  for (int i = 1; i <= 12; i++) {
    float a = float(i) * 2.399963;
    c += min(texture2D(tCabin, uv + vec2(0.5625 * cos(a), sin(a)) * ${f(REFLECTION_BLUR)} * sqrt(float(i) / 12.0)).rgb, vec3(2.0));
  }
  c /= 13.0;
  gl_FragColor = vec4(c * fresnel, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    });
    this.pane = new THREE.Mesh(geometry, material);
    this.pane.name = 'metro-window-reflection'; this.pane.renderOrder = 3; this.pane.visible = false;
    carriage.add(this.pane);
    this.eye.layers.set(MIRROR_LAYER);
  }

  update(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, t: number): void {
    if (this.taken >= MIRROR_AT.length || t < MIRROR_AT[this.taken]) return;
    while (this.taken < MIRROR_AT.length && t >= MIRROR_AT[this.taken]) this.taken++;
    this.capture(renderer, camera);
  }

  capture(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera): void {
    const { eye, scene, carriage, pane } = this;
    scene.updateMatrixWorld();
    const plane = carriage.matrixWorld.elements[12] + this.side * this.x, look = camera.getWorldDirection(new THREE.Vector3());
    eye.position.set(2 * plane - camera.position.x, camera.position.y, camera.position.z);
    eye.lookAt(eye.position.x - look.x, eye.position.y + look.y, eye.position.z + look.z);
    eye.projectionMatrix.copy(camera.projectionMatrix); eye.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    eye.updateMatrixWorld();
    pane.material.uniforms.uMirror.value.makeTranslation(0.5, 0.5, 0.5).multiply(new THREE.Matrix4().makeScale(0.5, 0.5, 0.5)).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse).multiply(carriage.matrixWorld);
    // jen vůz s cestujícími a světla, bez skel
    carriage.traverse((o) => o.layers.enable(MIRROR_LAYER));
    scene.traverse((o) => { if (o instanceof THREE.Light) o.layers.enable(MIRROR_LAYER); });
    carriage.getObjectByName('metro-ultra-glass')?.layers.disable(MIRROR_LAYER);
    pane.layers.disable(MIRROR_LAYER);
    const background = scene.background, previous = renderer.getRenderTarget(), xr = renderer.xr.enabled;
    scene.background = null;
    // s brýlemi by vykreslení nahradilo kameru odrazu kamerou očí
    renderer.xr.enabled = false;
    try {
      renderer.setRenderTarget(this.target);
      renderer.clear();
      renderer.render(scene, eye);
      pane.visible = true;
    } finally { renderer.setRenderTarget(previous); scene.background = background; renderer.xr.enabled = xr; }
  }

  /** plochu za okny uvolní scéna jízdy spolu s vozem */
  dispose(): void { this.target.dispose(); }
}
