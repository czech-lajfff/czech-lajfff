import * as THREE from 'three';
import type { AvatarDims, RideRig } from './avatarPose';
import type { HandGrip } from './crewPose';

/** Svislé madlo na skříni mezi sedadly, vůči středu levého sedadla. */
export function pedaloGrip(k: number): HandGrip {
  return { at: [0.35 * k, 0.375 * k, 0.375 * k], fingers: [0, 0, 1], palm: [1, 0, 0], curl: 0.95 };
}

/** Dvě nášlapné plochy, dvě kliky a náboj se stojinou v jedné dávce. */
export class PedaloDrive extends THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshStandardMaterial> {
  private readonly m = new THREE.Matrix4();

  constructor() {
    super(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ color: '#303438', roughness: 0.75 }), 6);
    this.name = 'pedalo-drive';
    this.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.frustumCulled = false;
  }

  pose(d: AvatarDims, rig: RideRig, phase: number): void {
    const [y, z] = rig.crank!, r = rig.crankR, m = this.m;
    const box = (i: number, x: number, h: number, f: number, w: number, t: number, l: number, pitch: number) => {
      m.makeRotationX(pitch).scale(size.set(w, t, l)).setPosition(x, h, f);
      this.setMatrixAt(i, m);
    };
    for (let side = 0; side < 2; side++) {
      const a = phase + side * Math.PI, dy = Math.sin(a) * r, dz = Math.cos(a) * r;
      const foot = 0.15 + 0.2 * Math.max(0, -Math.cos(a)), sign = side ? -1 : 1;
      box(side, sign * d.hipX, y + dy - 0.013 * Math.cos(foot), z + dz - 0.013 * Math.sin(foot), 0.145, 0.026, 0.105, foot);
      box(2 + side, sign * (d.hipX - 0.065), y + dy / 2 - 0.013, z + dz / 2, 0.018, 0.018, r + 0.018, -a);
    }
    box(4, 0, y - 0.013, z, 2 * d.hipX - 0.106, 0.028, 0.028, 0);
    const floor = -0.24 / this.parent!.scale.y;
    box(5, 0, (floor + y) / 2, z, 0.035, y - floor, 0.05, 0);
    this.instanceMatrix.needsUpdate = true;
  }

  override dispose(): this {
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
    return this;
  }
}
const size = new THREE.Vector3();
