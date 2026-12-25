import { applyLampLight } from './lampLight';
import * as THREE from 'three';
import { applySnow } from './surfaceWeather';
import { withNightVariant } from './nightVariant';
import type { FlatBox } from './flatRoofs';

/** Jediná nestínovaná dávka, tvrdý strop 1 536 trojúhelníků i v husté zástavbě. */
export class FlatRoofBatch {
  private mesh: THREE.InstancedMesh;
  private prev: FlatBox[] = [];
  private local = new THREE.Object3D();
  private color = new THREE.Color();
  constructor(group: THREE.Group) {
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.92 });
    applySnow(mat);
    applyLampLight(mat, 'object');
    withNightVariant(mat);
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), mat, 128);
    this.mesh.name = 'ploche-strechy';
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    group.add(this.mesh);
  }
  update(items: FlatBox[], cam: THREE.Vector3) {
    const m = this.mesh;
    if (items.length > m.instanceMatrix.count) {
      const dist = (b: FlatBox) => (b.x-cam.x)**2 + (b.y-cam.y)**2 + (b.z-cam.z)**2;
      items.sort((a,b) => dist(a)-dist(b));
      items.length = m.instanceMatrix.count;
    }
    if (items.length === this.prev.length && items.every((b,i) => b === this.prev[i])) return;
    this.prev = items;
    m.count = items.length;
    m.visible = !!items.length;
    items.forEach((b,i) => {
      this.local.position.set(b.x,b.y,b.z);
      this.local.rotation.y = b.yaw;
      this.local.scale.set(b.w,b.h,b.d);
      this.local.updateMatrix();
      m.setMatrixAt(i,this.local.matrix);
      m.setColorAt(i,this.color.setHex(b.color));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
}
