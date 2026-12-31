// Hladina v úrovni Ultra: vlny podle větru, zrcadlový obraz města, pěna u jezů a pilířů, brázdy, déšť (docs/ULTRA.md).
// Vymění jen materiál vody; geometrie, hladiny mezi jezy a uniformy zůstávají z createWater. Všechny pomocné průchody
// se kreslí hned po stínech, ještě před vymazáním cíle scény, takže se cíl uprostřed scény nepřepíná (na čipech Apple
// by se celý ukládal a znovu načítal). V prvním snímku s vodou se kreslí postaru, těsně před hladinou. Hra o nich
// nemusí vědět.
import * as THREE from 'three';
import type { UltraWaterContext } from './ultraWater';
import { reuseTitleMirror } from './titleMirror';
import { RiverMirror, VisibleQuery } from './RiverMirror';
import { FOAM_SIZE, foamPattern } from './riverFoam';
import { LampGlitter } from './lampGlitter';
import { riverDepth } from './riverDepth';
import { RiverMarks, piersInWater } from './riverMarks';
import { weirEdges } from '../../river';
import { RIVER_FRAGMENT, RIVER_VERTEX } from './riverShader';
import { WaveField } from './waves';
import { surfaceUniforms } from '../../surfaceWeather';

/** po takové době bez hladiny v záběru zrcadlo vrátí paměť (ms) */
export const MIRROR_IDLE_MS = 60_000;

export class UltraRiver {
  /** stejná síť s novým materiálem, jen pro překlad shaderu předem */
  readonly sample: THREE.Mesh;
  readonly mirror = new RiverMirror();
  readonly visible = new VisibleQuery();
  readonly marks: RiverMarks;
  private readonly waves = new WaveField();
  private readonly glitter = new LampGlitter();
  private readonly depthMap: THREE.DataTexture;
  private readonly foam: THREE.DataTexture;
  private readonly material: THREE.ShaderMaterial;
  private readonly uniforms: Record<string, THREE.IUniform>;
  private saved: Pick<THREE.Mesh, 'material' | 'receiveShadow' | 'onBeforeRender' | 'onAfterRender'> | null = null;
  private busy = false;
  private readonly hidden: THREE.Object3D[];
  private readonly dir = new THREE.Vector3();
  private readonly sun = new THREE.Color();
  private readonly fixed: number;
  private level = 0;
  /** kdy zrcadlo naposledy posloužilo (performance.now) */
  private mirrorAt = 0;
  /** scéna, ve které se hladina kreslí; jiné (interiéry, metro) se nechávají být */
  private scene: THREE.Scene | null = null;
  private shadowMap: THREE.WebGLShadowMap | null = null;
  private unhook = (): void => {};
  /** kamera, pro kterou se hladina kreslila v minulém snímku: jen pro ni se mapy kreslí před scénou */
  private drawnFor: THREE.Camera | null = null;
  /** kamera, pro kterou už jsou mapy v tomto snímku hotové */
  private preparedFor: THREE.Camera | null = null;

  constructor(private ctx: UltraWaterContext) {
    const { water, terrain, bridges } = ctx, depth = riverDepth(terrain.water, (x, z) => terrain.floorAt(x, z), (x, z) => terrain.quayAt(x, z), (x, z) => terrain.charlesWaterCut(x, z));
    const depthMap = this.depthMap = new THREE.DataTexture(depth.data, depth.width, depth.height, THREE.RedFormat);
    depthMap.minFilter = depthMap.magFilter = THREE.LinearFilter;
    depthMap.unpackAlignment = 1;
    depthMap.needsUpdate = true;
    const foam = this.foam = new THREE.DataTexture(foamPattern(), FOAM_SIZE, FOAM_SIZE, THREE.RedFormat);
    foam.wrapS = foam.wrapT = THREE.RepeatWrapping;
    foam.minFilter = THREE.LinearMipmapLinearFilter;
    foam.magFilter = THREE.LinearFilter;
    foam.generateMipmaps = true;
    foam.anisotropy = 8;
    foam.needsUpdate = true;
    this.marks = new RiverMarks(piersInWater([...bridges.walls, ...bridges.navigationWalls], terrain.water), weirEdges(terrain.water));
    this.uniforms = {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
      ...water.uniforms,
      uDepth: { value: depthMap },
      uDepthRect: { value: new THREE.Vector4(depth.x, depth.z, 1 / (depth.cell * depth.width), 1 / (depth.cell * depth.height)) },
      uFoamMap: { value: foam },
      uMarks: { value: this.marks.target.texture }, uMarksRect: { value: this.marks.rect },
      uMirror: { value: this.mirror.clean.texture }, uMirrorDepth: { value: this.mirror.target.depthTexture }, uMirrorMatrix: { value: this.mirror.matrix },
      uMirrorBack: { value: this.mirror.inverse }, uMirrorInfo: { value: new THREE.Vector3(0, 1, 1) },
      uWaves0: { value: this.waves.targets[0].texture }, uWaves1: { value: this.waves.targets[1].texture }, uWaves2: { value: this.waves.targets[2].texture },
      uRain: { value: 0 }, uRoof: surfaceUniforms.uRoof, uRoofAt: surfaceUniforms.uRoofAt, uRiverGlitter: { value: this.glitter.texture },
    };
    this.material = new THREE.ShaderMaterial({
      name: 'ultra:voda', uniforms: this.uniforms, vertexShader: RIVER_VERTEX, fragmentShader: RIVER_FRAGMENT,
      lights: true, fog: true, transparent: true, forceSinglePass: true, side: THREE.DoubleSide,
      // alfa cíle nese podíl zrcadlení mokré země (UltraPipeline): voda ji přepíše kladnou, dno pod ní už nezrcadlí
      blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.ZeroFactor,
    });
    this.sample = new THREE.Mesh(water.mesh.geometry, this.material);
    this.sample.receiveShadow = true;
    this.hidden = [water.mesh, ...ctx.hidden];
    this.fixed = this.hidden.length;
  }

  install(): void {
    if (this.saved) return;
    if (this.depthMap) this.depthMap.needsUpdate = true;
    if (this.foam) this.foam.needsUpdate = true;
    if (this.glitter) this.glitter.texture.needsUpdate = true;
    const { mesh } = this.ctx.water;
    this.saved = { material: mesh.material, receiveShadow: mesh.receiveShadow, onBeforeRender: mesh.onBeforeRender, onAfterRender: mesh.onAfterRender };
    mesh.material = this.material;
    mesh.receiveShadow = true;
    mesh.onBeforeRender = (renderer, scene, camera) => {
      if (this.busy) return;
      this.hook(renderer, scene as THREE.Scene);
      if (this.preparedFor !== camera) this.prepare(renderer, scene, camera);
      this.preparedFor = null;
      this.drawnFor = camera;
      this.visible.begin(renderer.getContext() as WebGL2RenderingContext);
    };
    mesh.onAfterRender = (renderer) => { if (!this.busy) this.visible.end(renderer.getContext() as WebGL2RenderingContext); };
  }

  uninstall(): void {
    if (!this.saved) return;
    Object.assign(this.ctx.water.mesh, this.saved);
    this.saved = null;
    this.unhook();
    this.scene = this.shadowMap = this.drawnFor = this.preparedFor = null;
    this.releaseMirror();
    // vypnutá voda (i úsporným základem režimu Auto) na kartě nic nedrží
    this.waves.release();
    this.marks.release();
    this.depthMap?.dispose();
    this.foam?.dispose();
    this.glitter?.texture.dispose();
  }

  /**
   * Zrcadlo je největší cíl vody (asi 50 MB): kdo je dlouho od řeky, ho nedrží. Dotaz na viditelnost běží dál: hladina
   * je jedna síť přes celé město a kreslí se i za domy, po vynulování by se zrcadlo hned založilo znovu.
   */
  private releaseMirror(): void {
    this.mirror.release();
    (this.uniforms.uMirrorInfo.value as THREE.Vector3).x = 0;
  }

  /**
   * three.js kreslí stíny hned po sestavení seznamu a teprve potom maže cíl scény. Mapy a zrcadlo se proto kreslí
   * za stíny: ty jsou z hlavní kamery jako dřív a žádný stav rendereru se přes snímek nepřenáší.
   */
  private hook(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
    this.scene = scene;
    const map = renderer.shadowMap;
    if (this.shadowMap === map) return;
    this.unhook();
    this.shadowMap = map;
    const own = map.render;
    let live = true;
    const wrapped: typeof own = (...args) => {
      own.apply(map, args);
      if (!live || this.busy) return;
      this.prepareAhead(renderer, args[1] as THREE.Scene, args[2]);
      if ((this.uniforms.uMirrorInfo.value as THREE.Vector3).x === 1 && performance.now() - this.mirrorAt > MIRROR_IDLE_MS) this.releaseMirror();
    };
    map.render = wrapped;
    // zabalil-li vykreslení mezitím ještě někdo, zůstane tenhle obal v řetězu jako prázdné propuštění, i po novém zapnutí
    this.unhook = () => { live = false; if (map.render === wrapped) map.render = own; };
  }

  private prepareAhead(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    if (scene !== this.scene) return;
    const again = this.drawnFor === camera;
    this.drawnFor = this.preparedFor = null;
    if (!again) return;
    this.prepare(renderer, scene, camera);
    this.preparedFor = camera;
  }

  /** hladina, na kterou se kamera dívá nejblíž; mezi jezy leží každá jinak vysoko */
  private nearestLevel(camera: THREE.Camera): number {
    const { water } = this.ctx.terrain, e = camera.matrixWorld.elements, x = e[12], z = e[14];
    this.dir.set(-e[8], 0, -e[10]);
    if (this.dir.lengthSq() < 1e-4) this.dir.set(-e[4], 0, -e[6]);
    this.dir.normalize();
    for (const d of [0, 12, 30, 60, 100, 160, 260, 400, 700]) for (const turn of d ? [0, 0.45, -0.45] : [0]) {
      const c = Math.cos(turn), s = Math.sin(turn), px = x + d * (c * this.dir.x - s * this.dir.z), pz = z + d * (s * this.dir.x + c * this.dir.z);
      const pool = water.poolNear(px, pz, 1);
      if (pool) return this.level = water.levelAt(px, pz, pool);
    }
    return this.level;
  }

  /**
   * Světla provozu mají velikost podle plátna nebo zvětšenou pro viditelnost zdálky. V menším zrcadle by z nich
   * byly rudé skvrny přes půl řeky; vozidla se vyměňují, proto se hledají znovu.
   */
  private hideLights(scene: THREE.Scene): void {
    this.hidden.length = this.fixed;
    // ohňostroj si odraz kreslí sám (attractions/Fireworks.ts); v zrcadle by byl dvakrát a o dvě volání navíc
    for (const name of ['night-traffic', 'traffic-lights', 'traffic-car-lights', 'newyear-fireworks', 'newyear-smoke', 'newyear-city']) {
      const o = scene.getObjectByName(name);
      if (o) this.hidden.push(o);
    }
  }

  private prepare(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    const u = this.uniforms, info = u.uMirrorInfo.value as THREE.Vector3;
    this.visible.look(camera.matrixWorld);
    if (this.visible.visible) {
      this.busy = true;
      const target = renderer.getRenderTarget(), { autoReset } = renderer.info, shadows = renderer.shadowMap, auto = shadows.autoUpdate, stale = shadows.needsUpdate;
      renderer.info.autoReset = false;
      shadows.autoUpdate = shadows.needsUpdate = false;
      try {
        const wave = u.uWave.value as THREE.Vector4, dir = u.uWaveDir.value as THREE.Vector2, eye = camera.matrixWorld.elements;
        u.uRain.value = this.ctx.rain();
        this.waves.render(renderer, u.uTime.value as number, Math.max(0, (wave.z - 0.26) / 0.03), Math.atan2(dir.y, dir.x));
        this.marks.update(renderer, eye[12], eye[14]);
        if (u.uRiverLamp.value > 0.01) this.glitter.update(this.dir.set(eye[12], eye[13], eye[14]), this.ctx.terrain, this.ctx.lamps);
        const level = this.nearestLevel(camera);
        if (eye[13] > level + 0.05 && camera instanceof THREE.PerspectiveCamera) {
          this.mirrorAt = performance.now();
          if (reuseTitleMirror.has(camera) && info.x === 1) {
            this.mirror.stats.calls = this.mirror.stats.triangles = 0;
          } else {
            // kotouč Slunce dává hladině zvlášť přesnější odlesk, v zrcadlovém obraze by se zdvojil
            const sun = this.ctx.sky.skyUniforms.uSunCol.value as THREE.Color;
            this.sun.copy(sun);
            sun.setRGB(0, 0, 0);
            this.hideLights(scene);
            try { this.mirror.render(renderer, scene, camera, level, this.hidden); } finally { sun.copy(this.sun); }
            info.set(1, this.mirror.target.height, camera.projectionMatrix.elements[5]);
          }
        }
      } finally {
        renderer.setRenderTarget(target);
        renderer.info.autoReset = autoReset;
        shadows.autoUpdate = auto;
        shadows.needsUpdate = stale;
        this.busy = false;
      }
    }
  }
}
