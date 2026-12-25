import * as THREE from 'three';
import { FLOODLIT } from '../data/floodlit';
import type { StreetLamps } from '../city/StreetLamps';
import type { Terrain } from './Terrain';
import { LIGHT_COLS, LIGHT_ROWS, stampReflection } from './waterDetail';

/** Jen při pohybu kamery nebo změně zdrojů, nejvýš pětkrát za sekundu.
 * Směr pohledu se do atlasu nepromítá: při pouhém otáčení se nic nepřepočítá. */
export class RiverLights {
  readonly eye = new THREE.Vector3(Infinity, 0, 0);
  private data = new Uint8Array(LIGHT_COLS * LIGHT_ROWS * 2);
  readonly texture = new THREE.DataTexture(this.data, LIGHT_COLS, LIGHT_ROWS, THREE.RGFormat);
  private nextUpdate = 0;
  private revision = -1;
  private zones: { x: number; z: number; y: number; width: number }[];

  constructor(floor: (x: number, z: number) => number) {
    this.texture.wrapS = THREE.RepeatWrapping;
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
    this.zones = FLOODLIT.map(q => ({ ...q, y: floor(q.x, q.z) + 22, width: Math.min(q.hx, q.hz) * 0.66 }));
  }

  update(cam: THREE.Vector3, terrain: Terrain, lamps: StreetLamps) {
    const now = performance.now(); // kamera se pohybuje i při zastavené simulaci
    if (now < this.nextUpdate || (this.revision === lamps.riverRevision && this.eye.distanceToSquared(cam) < 1)) return;
    this.nextUpdate = now + 200; this.revision = lamps.riverRevision;
    this.eye.copy(cam);
    const water = terrain.waterLevelNear(cam.x, cam.z), eye = Math.max(1, cam.y - water);
    this.data.fill(0);
    for (const l of lamps.lampsOverRiver(cam.x, cam.z)) {
      const s = l.light;
      stampReflection(this.data, s.x - cam.x, s.z - cam.z, eye, Math.max(2, l.y + s.h - water), 2.1, s.power, 0);
    }
    for (const q of this.zones)
      stampReflection(this.data, q.x - cam.x, q.z - cam.z, eye, Math.max(3, q.y - water), q.width, 1, 1);
    this.texture.needsUpdate = true;
  }
}
