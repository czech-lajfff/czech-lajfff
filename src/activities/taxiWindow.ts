import * as THREE from 'three';
import { withHeadlights } from '../vehicles/headlights';

/** Stažená zadní okna pouze na obsazeném taxi. Otevře i plnou karoserii pod
 * sklem; průhled zůstává v neprůhledném průchodu, bez řazení nebo další sítě. */
export class TaxiWindow {
  private variant?: THREE.MeshStandardMaterial;
  private restore?: () => void;

  open(root: THREE.Object3D): void {
    this.close();
    const body = root.getObjectByName('car-body');
    if (!(body instanceof THREE.Mesh) || !(body.material instanceof THREE.MeshStandardMaterial)) return;
    const original = body.material;
    if (!this.variant) {
      const mat = original.clone();
      withHeadlights(mat);
      mat.onBeforeCompile = (sh, renderer) => {
        original.onBeforeCompile(sh, renderer);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 taxiLocal;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\ntaxiLocal = position;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 taxiLocal;')
          .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
if (abs(taxiLocal.x) > .67 && taxiLocal.y > .99 && taxiLocal.y < 1.38 &&
    taxiLocal.z < -.34 && taxiLocal.z > -1.28 + 1.10 * (taxiLocal.y - .95)) discard;`);
      };
      mat.customProgramCacheKey = () => original.customProgramCacheKey() + '|taxi-window';
      this.variant = mat;
    }
    body.material = this.variant;
    this.restore = () => { body.material = original; };
  }
  close(): void { this.restore?.(); this.restore = undefined; }
}
