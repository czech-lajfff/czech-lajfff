// A single instanced draw for the small fragments left on the road after car impacts.
import * as THREE from 'three';
import type { CarImpact } from './carDamage';

const CAPACITY = 48;
const SHARDS: readonly (readonly [number, number, number, number, number, number, number, number, number, string])[] = [
  [-0.46, 0.03, -0.10, -0.23, 0.025, -0.30, -0.12, 0.02, -0.02, '#aebbc0'],
  [-0.28, 0.025, 0.08, -0.10, 0.02, -0.19, 0.06, 0.035, -0.08, '#788c94'],
  [-0.09, 0.02, 0.31, 0.11, 0.025, 0.17, 0.27, 0.02, 0.35, '#a5b2b5'],
  [0.20, 0.02, 0.26, 0.34, 0.035, 0.10, 0.47, 0.025, 0.30, '#6d7f85'],
  [0.27, 0.025, -0.03, 0.49, 0.02, -0.18, 0.20, 0.04, -0.25, '#323638'],
  [-0.05, 0.02, -0.28, 0.12, 0.025, -0.38, 0.26, 0.02, -0.20, '#aebbc0'],
  [-0.40, 0.025, 0.24, -0.22, 0.02, 0.17, -0.12, 0.04, 0.31, '#8e2522'],
  [0.04, 0.025, 0.02, 0.16, 0.02, -0.06, 0.29, 0.025, 0.04, '#ce6c28'],
];

function debrisGeometry(): THREE.BufferGeometry {
  const positions: number[] = [], colors: number[] = [];
  for (const [ax, ay, az, bx, by, bz, cx, cy, cz, hex] of SHARDS) {
    const color = new THREE.Color(hex);
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    for (let i = 0; i < 3; i++) colors.push(color.r, color.g, color.b);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Fixed-capacity pool: adding another crash only reuses the oldest cluster and never creates per-car meshes. */
export class CarDamageDebris {
  readonly mesh: THREE.InstancedMesh;
  private cursor = 0;
  private count = 0;
  private readonly matrix = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly quaternion = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor() {
    this.mesh = new THREE.InstancedMesh(debrisGeometry(), new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.92, metalness: 0.02, side: THREE.DoubleSide,
    }), CAPACITY);
    this.mesh.name = 'car-crash-debris';
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
  }

  get clusters(): number { return this.count; }

  add(carX: number, carY: number, carZ: number, heading: number, impact: CarImpact): void {
    const c = Math.cos(heading), s = Math.sin(heading);
    this.position.set(carX + impact.x * c + impact.z * s, carY + 0.025, carZ - impact.x * s + impact.z * c);
    this.quaternion.setFromAxisAngle(this.up, heading + impact.severity * 0.7);
    const size = 0.45 + impact.severity * 0.4;
    this.scale.set(size, size, size);
    this.matrix.compose(this.position, this.quaternion, this.scale);
    this.mesh.setMatrixAt(this.cursor, this.matrix);
    this.cursor = (this.cursor + 1) % CAPACITY;
    this.count = Math.min(CAPACITY, this.count + 1);
    this.mesh.count = this.count;
    this.mesh.visible = true;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

