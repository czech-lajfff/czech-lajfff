// Zakotvené lodě a hausbóty po dlaždicích: jedna síť a jeden materiál na dlaždici, tvar skládá shipShape.ts.
import * as THREE from 'three';
import type { Collision, Seg } from './Collision';
import type { WorldStream } from './WorldStream';
import { applyLampLight } from './lampLight';
import { nightOnly, withNightVariant } from './nightVariant';
import { findGangway, isMooredShip, shipOutline, shipShape } from './shipShape';
import { applySnow } from './surfaceWeather';

/** odsud blíž se kreslí i zábradlí a rámy oken (m) */
const FINE = 220;

export class MooredShips {
  readonly group = new THREE.Group();
  private readonly lamp = { value: 0 };
  private readonly material: THREE.MeshStandardMaterial;
  private readonly tiles = new Map<string, { mesh: THREE.Mesh; coarse: number }>();

  constructor(world: WorldStream, scene: THREE.Scene, private readonly col: Collision) {
    this.group.name = 'zakotvene-lode';
    scene.add(this.group);
    const mat = this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uShipLamp = this.lamp;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aLit;\nvarying float vLit;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLit = aLit;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uShipLamp;\nvarying float vLit;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + nightOnly('totalEmissiveRadiance += vec3(1.0, 0.68, 0.34) * (max(vLit, 0.0) * uShipLamp * 0.9);'))
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nfloat shipGlass = step(0.5, abs(vLit));\nroughnessFactor = mix(roughnessFactor, 0.1, shipGlass);')
        .replace('#include <opaque_fragment>', `
#ifndef USE_ENVMAP
#ifdef USE_FOG
// bez mapy okolí odráží sklo oblohu v barvě obzoru, šikmo víc, shora tmavou vodu
if (shipGlass > 0.5) {
  vec3 shipEye = normalize(vViewPosition), shipUp = vec3(viewMatrix[1].xyz);
  float grazing = 1.0 - clamp(dot(normal, shipEye), 0.0, 1.0), rise = dot(reflect(-shipEye, normal), shipUp);
  outgoingLight += fogColor * mix(vec3(0.42, 0.5, 0.5), mix(vec3(0.82, 0.92, 1.0), vec3(0.55, 0.75, 1.0), smoothstep(0.0, 0.5, rise)), smoothstep(-0.12, 0.02, rise)) * (0.05 + 0.22 * pow(grazing, 3.0));
}
#endif
#endif
#include <opaque_fragment>`);
    };
    mat.customProgramCacheKey = () => 'moored-ship';
    applySnow(mat); applyLampLight(mat, 'object'); withNightVariant(mat);
    world.onTileLoaded.push(({ key, data }) => this.load(key, data.buildings));
    world.onTileUnloaded.push(({ key }) => this.unload(key));
  }

  private load(key: string, buildings: readonly { id: number; t?: string; p: ArrayLike<number> }[]): void {
    this.unload(key);
    const position: number[] = [], color: number[] = [], lit: number[] = [], main: number[] = [], fine: number[] = [], walls: Seg[] = [];
    for (const b of buildings) {
      if (!isMooredShip(b)) continue;
      const outline = shipOutline(b.p), { terrain } = this.col;
      const x = outline.reduce((s, p) => s + p[0], 0) / outline.length, z = outline.reduce((s, p) => s + p[1], 0) / outline.length;
      const level = terrain.waterLevelNear(x, z, 40);
      const gangway = findGangway(outline, (u, v) => terrain.isWater(u, v), (u, v) => this.col.groundAt(u, v, Infinity).y, level);
      const ship = shipShape(b.id, outline, level, (r) => THREE.ShapeUtils.triangulateShape(r.map(([u, v]) => new THREE.Vector2(u, v)), []), gangway);
      const first = position.length / 3;
      // po částech: rozbalení velkého pole do argumentů by přeteklo zásobník
      for (const [from, to] of [[ship.position, position], [ship.color, color], [ship.lit, lit]]) for (const v of from) to.push(v);
      ship.index.forEach((v, i) => (i < ship.coarse ? main : fine).push(v + first));
      const block = (a: readonly number[], c: readonly number[], base: number, top: number) => walls.push({ ax: a[0], az: a[1], bx: c[0], bz: c[1], base, top, id: -1 });
      outline.forEach((a, i) => block(a, outline[(i + 1) % outline.length], level - 3, level + ship.height));
      if (gangway) {
        // na loď se nevstupuje: lávku uzavírá branka na břehu
        const { from, to, y0, y1 } = gangway, l = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1, sx = -(to[1] - from[1]) / l * 0.65, sz = (to[0] - from[0]) / l * 0.65;
        const low = Math.min(y0, y1) - 0.3, high = Math.max(y0, y1) + 1.8;
        for (const s of [1, -1]) block([from[0] + sx * s, from[1] + sz * s], [to[0] + sx * s, to[1] + sz * s], low, high);
        block([to[0] + sx, to[1] + sz], [to[0] - sx, to[1] - sz], low, high);
      }
    }
    if (!position.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    g.setAttribute('aLit', new THREE.Float32BufferAttribute(lit, 1));
    g.setIndex(main.concat(fine));
    g.computeVertexNormals(); g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    this.tiles.set(key, { mesh, coarse: main.length });
    this.col.addSegs('ships:' + key, walls);
  }

  private unload(key: string): void {
    const t = this.tiles.get(key);
    if (!t) return;
    this.group.remove(t.mesh); t.mesh.geometry.dispose();
    this.tiles.delete(key); this.col.removeTile('ships:' + key);
  }

  update(camera: THREE.Vector3, lamp: number): void {
    this.lamp.value = lamp;
    for (const { mesh, coarse } of this.tiles.values()) {
      const s = mesh.geometry.boundingSphere!;
      mesh.geometry.setDrawRange(0, camera.distanceTo(s.center) - s.radius < FINE ? Infinity : coarse);
    }
  }
}
