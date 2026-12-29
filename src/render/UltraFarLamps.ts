// Ultra: teplé linie ulic v nočním pohledu z výšky. Body lamp celého města v jednom statickém `Points` (jedno volání) a pod
// nimi světlo na zemi do 2 km přes vzdálenou mapu lamp (`StreetLamps.farLights`), takže terén nedostává další texturu.
// V dlaždicích, kde už stojí skutečné lampy, se body nekreslí.
import * as THREE from 'three';
import { cellsOf, farLampsAt } from '../city/farLamps';
import { gasLit, inHistoricCore } from '../city/lampLayout';
import type { StreetLamps } from '../city/StreetLamps';
import type { LightSource } from '../world/lampLight';
import { lightInFogGLSL } from '../world/fogLight';
import { ultraMode } from './ultraMode';

const HEAD = 7.9;
/** barvy jako skutečné lampy (`LIGHT` ve StreetLamps): stožáry, kandelábry v centru, plyn */
const COLORS: LightSource['color'][] = [[1, 0.83, 0.6], [1, 0.76, 0.47], [1, 0.68, 0.32]];
const kindAt = (x: number, z: number): number => gasLit(x, z) ? 2 : inHistoricCore(x, z) ? 1 : 0;
/** za kolik sekund body dlaždice zhasnou, když v ní přibyly skutečné lampy */
const HANDOVER = 1.2;
/** poloviční strana mapy světla na zemi, dál se zdroje nehledají (m) */
const MAP_HALF = 2048;

export interface FarLampsDeps {
  scene: THREE.Scene;
  camera: THREE.Camera;
  lamps: StreetLamps;
  load: () => Promise<Float32Array>;
  tile: number;
  tiles: { minTx: number; minTz: number; maxTx: number; maxTz: number };
  heightAt: (x: number, z: number) => number;
  deckAt: (x: number, z: number) => number | null;
  outdoors: () => boolean;
}

export class UltraFarLamps {
  readonly points: THREE.Points;
  private material: THREE.ShaderMaterial;
  private mask: THREE.DataTexture;
  private pos: Float32Array;
  private cells: Map<string, number[]>;
  private lights = new Map<string, LightSource[]>();
  private kind: Uint8Array;
  private real: Uint8Array;
  private fading = false;
  private last = 0;
  private done = 0;
  private revision = -1;
  private high = false;
  private size = new THREE.Vector2();

  constructor(private d: FarLampsDeps, private xz: Float32Array) {
    const { minTx, minTz, maxTx, maxTz } = d.tiles, w = maxTx - minTx + 1, h = maxTz - minTz + 1;
    this.real = new Uint8Array(w * h);
    this.kind = new Uint8Array(xz.length / 2);
    this.mask = new THREE.DataTexture(new Uint8Array(w * h), w, h, THREE.RedFormat, THREE.UnsignedByteType);
    this.mask.unpackAlignment = 1;
    this.mask.needsUpdate = true;
    this.cells = cellsOf(xz, d.tile);
    this.pos = new Float32Array(xz.length / 2 * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aKind', new THREE.BufferAttribute(this.kind, 1));
    this.material = farLampsMaterial(d.lamps.on, this.mask, d.tile, minTx, minTz);
    this.points = new THREE.Points(g, this.material);
    this.points.name = 'far-lamps';
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    this.points.visible = false;
    // zrcadlo řeky má menší cíl než obrazovka, body v něm mají být ve stejném poměru k obrazu
    this.points.onBeforeRender = (r) => { this.material.uniforms.uViewH.value = r.getRenderTarget()?.height ?? r.getDrawingBufferSize(this.size).y; };
  }

  /** výšky po částech, potom jen viditelnost a dlaždice se skutečnými lampami */
  update(): void {
    const { d } = this, cam = d.camera.position, n = this.xz.length / 2;
    if (this.done < n) {
      const t0 = performance.now();
      do {
        const end = Math.min(n, this.done + 64);
        for (let i = this.done; i < end; i++) {
          const x = this.xz[i * 2], z = this.xz[i * 2 + 1];
          this.pos.set([x, (d.deckAt(x, z) ?? d.heightAt(x, z)) + HEAD, z], i * 3);
          this.kind[i] = kindAt(x, z);
        }
        this.done = end;
      } while (this.done < n && performance.now() - t0 < 1);
      if (this.done < n) return;
      this.points.geometry.attributes.position.needsUpdate = this.points.geometry.attributes.aKind.needsUpdate = true;
    }
    const k = d.lamps.on.value > 0.02 && d.outdoors() ? farLampsAt(cam.y - d.heightAt(cam.x, cam.z)) : 0;
    this.points.visible = k > 0;
    this.material.uniforms.uHigh.value = k;
    if (k > 0 !== this.high) {
      this.high = k > 0;
      d.lamps.farLights = this.high ? (x, z) => this.around(x, z) : null;
      d.lamps.light.invalidate(1);
    }
    if (!this.high) return;
    const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (d.lamps.layoutRevision !== this.revision) this.syncTiles();
    if (this.fading) this.fade(dt);
  }

  private syncTiles(): void {
    this.revision = this.d.lamps.layoutRevision;
    const { minTx, minTz, maxTx, maxTz } = this.d.tiles;
    let i = 0;
    for (let tz = minTz; tz <= maxTz; tz++) for (let tx = minTx; tx <= maxTx; tx++) this.real[i++] = this.d.lamps.laidOut(`${tx},${tz}`) ? 255 : 0;
    this.fading = true;
  }

  /** Skutečné lampy se rozsvítí hned, body pod nimi zhasnou plynule; po uvolnění dlaždice se body vrátí hned, aby ulice nezhasla. */
  private fade(dt: number): void {
    const a = this.mask.image.data as Uint8Array, step = Math.max(1, Math.round(dt * 255 / HANDOVER));
    this.fading = false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] === this.real[i]) continue;
      a[i] = Math.min(this.real[i], a[i] + step);
      if (a[i] !== this.real[i]) this.fading = true;
    }
    this.mask.needsUpdate = true;
  }

  /** zdroje pro vzdálenou mapu světla: jen uvnitř mapy a v dlaždicích bez skutečných lamp, od nejbližší (při zaplnění mapy vypadnou rohy) */
  private around(x: number, z: number): LightSource[] {
    const T = this.d.tile, out: LightSource[] = [], tiles: [string, number][] = [], at = (v: number) => Math.floor(v / T);
    for (let tz = at(z - MAP_HALF); tz <= at(z + MAP_HALF); tz++) for (let tx = at(x - MAP_HALF); tx <= at(x + MAP_HALF); tx++) {
      const key = `${tx},${tz}`;
      if (!this.d.lamps.laidOut(key)) tiles.push([key, Math.hypot((tx + 0.5) * T - x, (tz + 0.5) * T - z)]);
    }
    for (const [key] of tiles.sort((a, b) => a[1] - b[1])) {
      let l = this.lights.get(key);
      if (!l) {
        l = [];
        const c = this.cells.get(key) ?? [];
        for (let i = 0; i < c.length; i += 2) {
          const x = c[i], z = c[i + 1], deck = this.d.deckAt(x, z);
          const layer = deck === null ? undefined : deck - this.d.heightAt(x, z) > 1 ? 'bridge' : 'both';
          l.push({ x, z, h: HEAD, power: 0.75, color: COLORS[kindAt(x, z)], fan: null, layer });
        }
        this.lights.set(key, l);
      }
      for (const s of l) if (Math.abs(s.x - x) <= MAP_HALF && Math.abs(s.z - z) <= MAP_HALF) out.push(s);
    }
    return out;
  }

  dispose(): void {
    this.d.lamps.farLights = null;
    this.d.lamps.light.invalidate(1);
    this.points.removeFromParent();
    this.points.geometry.dispose();
    this.material.dispose();
    this.mask.dispose();
  }
}

function farLampsMaterial(on: { value: number }, mask: THREE.Texture, tile: number, tx: number, tz: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsLib.fog, uOn: on, uHigh: { value: 0 }, uViewH: { value: 720 }, uTiles: { value: mask }, uTile: { value: new THREE.Vector3(tx, tz, tile) } },
    fog: true, transparent: true, depthWrite: false,
    // Větší z hodnot, ne součet: ulice mířící do dálky má na pixelu i deset lamp a součet z ní dělal tlustý bílý pruh.
    // Alfu nechá být stejně jako GLOW_BLENDING (nese podíl zrcadlení mokré země).
    blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    blendEquationAlpha: THREE.AddEquation, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */ `
      uniform float uOn; uniform float uHigh; uniform float uViewH; uniform sampler2D uTiles; uniform vec3 uTile;
      attribute float aKind;
      varying float vA; varying vec3 vCol;
      #include <fog_pars_vertex>
      void main() {
        ivec2 t = ivec2(floor(position.xz / uTile.z) - uTile.xy);
        float real = texelFetch(uTiles, t, 0).r;
        vec3 to = cameraPosition - position;
        float d = length(to), px = uViewH / 720.0;
        vCol = aKind < 0.5 ? vec3(1.0, 0.83, 0.6) : aKind < 1.5 ? vec3(1.0, 0.76, 0.47) : vec3(1.0, 0.68, 0.32);
        // kousek ke kameře, aby lampa nezapadla do hrubšího terénu; víc ne, jinak by prosvítala domem před sebou
        vec4 mvPosition = viewMatrix * vec4(position + to / max(d, 1.0) * min(d * 0.003 + 0.5, 5.0), 1.0);
        gl_PointSize = clamp(6400.0 / d, 2.2, 6.0) * px;
        // Bodů na pixel s dálkou přibývá: jas musí klesat, jinak by se na obzoru slily v kouli jako světla letiště.
        vA = (1.0 - real) * uOn * uHigh * pow(min(1.0, 1000.0 / d), 0.75);
        gl_Position = projectionMatrix * mvPosition;
        if (vA < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying float vA; varying vec3 vCol;
      #include <fog_pars_fragment>
      void main() {
        vec2 c = gl_PointCoord * 2.0 - 1.0;
        float r2 = dot(c, c), a = vA * (exp2(-r2 * 5.0) - 0.03);
        #ifdef USE_FOG
          a *= ${lightInFogGLSL('vFogDepth', 0.4)};
        #endif
        if (a <= 0.0) discard;
        gl_FragColor = vec4(vCol, a);
        #include <display_color>
        gl_FragColor.rgb *= 1.6 * a; // maximum váhu zdroje nebere, musí být v barvě
      }`,
  });
}

/** přihlásí vzdálené lampy k Ultra; `prepare` přeloží shader předem, ať se první vystoupání nezasekne; vrácenou funkci volá smyčka hry */
export function registerUltraFarLamps(d: FarLampsDeps, prepare: (o: THREE.Object3D) => Promise<unknown>): () => void {
  let far: UltraFarLamps | null = null;
  ultraMode.register<Float32Array>({
    name: 'ulice z výšky',
    load: d.load,
    apply: (xz) => { far = new UltraFarLamps(d, xz); d.scene.add(far.points); return prepare(far.points); },
    remove: () => { far?.dispose(); far = null; },
  });
  return () => far?.update();
}
