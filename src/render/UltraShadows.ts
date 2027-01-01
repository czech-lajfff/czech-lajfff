// Kaskády stínů pro Ultra (docs/ULTRA.md). Stínová mapa hry (90 m kolem hráče, sky.sun) zůstává prostřední úrovní,
// přidává se podrobná před kamerou a hrubá pro ulice v dálce. Obě jsou stínové mapy světel s nulovou silou: three.js
// je kreslí i předává shaderům samo a program s více než jednou mapou pozná `CASCADES` v core/cityLighting.ts.
import * as THREE from 'three';
import type { Sky } from '../world/Environment';
import { snapShadow } from '../world/skyLight';
import { cascades } from './nearShadow';

/** polovina strany čtverce (m) */
export const NEAR_HALF = 20, FAR_HALF = 320;
const FAR_SIZE = 2048;
/** vzdálená mapa se překreslí po posunu hráče, po otočení Slunce a pro nově načtené dlaždice */
const FAR_STEP = 16, FAR_TURN = Math.cos(0.12 * Math.PI / 180), FAR_INTERVAL = 1500;

/** má se vzdálená mapa překreslit? `turn` = kosinus úhlu od minulého směru světla */
export const farStale = (moved: number, turn: number, age: number): boolean =>
  moved > FAR_STEP || turn < FAR_TURN || age > FAR_INTERVAL;

function cascade(half: number, distance: number, depth: number, name: string): THREE.DirectionalLight {
  const light = new THREE.DirectionalLight('#ffffff', 0), camera = light.shadow.camera;
  light.name = name;
  camera.left = camera.bottom = -half;
  camera.right = camera.top = half;
  camera.near = 1;
  camera.far = depth;
  light.userData.distance = distance;
  return light;
}

export class UltraShadows {
  private readonly near = cascade(NEAR_HALF, 300, 600, 'ultra:stíny blízko');
  private readonly far = cascade(FAR_HALF, 700, 1400, 'ultra:stíny daleko');
  private readonly nearCenter = new THREE.Vector3(1e6, 0, 0);
  private readonly farCenter = new THREE.Vector3(1e6, 0, 0);
  private readonly farDir = new THREE.Vector3();
  private readonly focus = new THREE.Vector3();
  private farAt = -Infinity;
  private midHalf = 0;
  private suspended = false;
  private savedFarNeedsUpdate = false;

  constructor(private scene: THREE.Scene, private sky: Sky) {
    this.near.shadow.bias = -0.00003;
    this.near.shadow.normalBias = 0.03;
    this.far.shadow.bias = -0.0001;
    this.far.shadow.normalBias = 0.4;
    this.far.shadow.radius = 1.6;
    this.far.shadow.mapSize.set(FAR_SIZE, FAR_SIZE);
    this.far.shadow.autoUpdate = false;
  }

  /** světlo se vzdálenou stínovou mapou */
  get distant(): THREE.DirectionalLight { return this.far; }
  /** obě přídavná světla i jejich cíle (aby je úvodní `titleLayers` neskryl a nezměnil klíč programů) */
  get lights(): readonly THREE.Object3D[] { return [this.near, this.near.target, this.far, this.far.target]; }
  /** jsou kaskády pozastavené (úvodní panorama bez přídavných stínových průchodů)? */
  get isSuspended(): boolean { return this.suspended; }

  /** pozastaví přídavné stínové průchody bez odpojení světel, aby zůstal shodný klíč programů */
  setSuspended(on: boolean): void {
    if (this.suspended === on) return;
    this.suspended = on;
    if (on) {
      this.savedFarNeedsUpdate = this.far.shadow.needsUpdate;
      this.pause();
    } else {
      const sun = this.sky.sun;
      this.near.castShadow = this.far.castShadow = sun.castShadow;
      if (this.near.parent && sun.castShadow && !this.sky.shadowsHidden) {
        this.near.shadow.intensity = this.far.shadow.intensity = sun.shadow.intensity;
        this.near.shadow.autoUpdate = sun.shadow.autoUpdate || !this.near.shadow.map;
        this.far.shadow.needsUpdate = this.savedFarNeedsUpdate || !this.far.shadow.map;
      }
      this.savedFarNeedsUpdate = false;
    }
  }

  private pause(): void {
    this.near.shadow.autoUpdate = this.far.shadow.autoUpdate = false;
    this.near.shadow.needsUpdate = this.far.shadow.needsUpdate = false;
    this.near.shadow.intensity = this.far.shadow.intensity = 0;
    cascades.size = 0;
    cascades.mid = cascades.near = cascades.far = null;
  }

  add(): void { this.scene.add(this.near, this.near.target, this.far, this.far.target); }
  remove(): void {
    cascades.size = 0;
    cascades.mid = cascades.near = cascades.far = null;
    this.scene.remove(this.near, this.near.target, this.far, this.far.target);
    this.release();
  }

  /** Odpojení ani nulová síla světel paměť nevrátí. Chybějící mapy vynutí po zapnutí obě aktualizace i bez pohybu. */
  private release(): void {
    for (const { shadow } of [this.near, this.far]) {
      shadow.map?.dispose();
      shadow.map = null;
    }
  }

  update(camera: THREE.PerspectiveCamera, now = performance.now()): void {
    const { near, far, focus } = this, sun = this.sky.sun, dir = this.sky.lightDir;
    near.castShadow = far.castShadow = sun.castShadow;
    if (this.suspended) { this.pause(); return; }
    // stíny schované Autem: kaskády se nekreslí a nedrží paměť, castShadow zůstává kvůli klíči programů
    if (this.sky.shadowsHidden) { this.pause(); this.release(); return; }
    // podíl střední mapy na metr pro šířku okraje stínu (core/cityLighting.ts); podrobná mapa vlastní poloměr nepoužívá
    near.shadow.radius = 1 / (2 * sun.shadow.camera.right);
    if (!sun.castShadow) { cascades.size = 0; return; }
    // podrobná mapa má poloviční rozlišení střední, i tak je na metr dvakrát jemnější
    const size = Math.max(1024, sun.shadow.mapSize.x / 2);
    if (near.shadow.mapSize.x !== size) {
      near.shadow.mapSize.set(size, size);
      near.shadow.map?.dispose();
      near.shadow.map = null;
    }
    near.shadow.intensity = far.shadow.intensity = sun.shadow.intensity;
    // střed před kamerou, ve výšce hráče; mřížka se posouvá po celých texelech, okraje se tedy nechvějí
    camera.getWorldDirection(focus);
    focus.y = 0;
    if (focus.lengthSq() > 1e-6) focus.normalize();
    focus.multiplyScalar(NEAR_HALF * 0.6);
    focus.set(camera.position.x + focus.x, sun.target.position.y, camera.position.z + focus.z);
    snapShadow(this.nearCenter, focus, dir, 2 * NEAR_HALF / size);
    this.place(near, this.nearCenter);
    near.shadow.autoUpdate = sun.shadow.autoUpdate || !near.shadow.map;
    // mapa 90 m se kreslí dřív než podrobná a potřebuje už její novou polohu; nepřekreslí-li se, platí ta minulá
    if (near.shadow.autoUpdate) {
      near.updateMatrixWorld();
      near.target.updateMatrixWorld();
      near.shadow.updateMatrices(near);
      cascades.matrix.copy(near.shadow.matrix);
    }
    cascades.mid = sun.shadow;
    cascades.near = near.shadow;
    cascades.far = far.shadow;
    cascades.size = 2 * NEAR_HALF;
    const half = sun.shadow.camera.right;
    if (!far.shadow.map || half !== this.midHalf || (sun.shadow.autoUpdate && farStale(this.farCenter.distanceTo(sun.target.position), this.farDir.dot(dir), now - this.farAt))) {
      this.midHalf = half;
      this.farAt = now;
      this.farDir.copy(dir);
      snapShadow(this.farCenter, sun.target.position, dir, 2 * FAR_HALF / FAR_SIZE);
      this.place(far, this.farCenter);
      // Přechod mezi mapami začíná na 86 %. Rezerva na filtr a posun středu do příští obnovy.
      cascades.midCoverage.set(this.farCenter, 0.8 * half - FAR_STEP);
      far.shadow.needsUpdate = true;
    }
  }

  private place(light: THREE.DirectionalLight, center: THREE.Vector3): void {
    light.target.position.copy(center);
    light.position.copy(center).addScaledVector(this.sky.lightDir, light.userData.distance as number);
  }

  dispose(): void {
    this.remove();
    this.near.dispose();
    this.far.dispose();
  }
}
