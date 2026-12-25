import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface DroneVisualState { yaw: number; pitch: number; roll: number; rotorSpeed: number; cameraPitch?: number }

/** An unbranded quadcopter; both opaque frame and interchangeable rotor geometry use shared materials. */
export class DroneMesh {
  readonly root = new THREE.Group();
  private readonly bodyMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.7 });
  private readonly rotorMaterial = new THREE.MeshStandardMaterial({ color: 0x45535d, transparent: true, opacity: 0.8, side: THREE.DoubleSide });
  private readonly bodyGeometry: THREE.BufferGeometry;
  private readonly blades: THREE.BufferGeometry;
  private readonly discs: THREE.BufferGeometry;
  private readonly rotors: THREE.InstancedMesh;
  private readonly lightGeometry: THREE.BufferGeometry;
  private readonly lightMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  private angle = 0;
  private cameraStart = 0;
  private cameraPositions = new Float32Array();
  private cameraNormals = new Float32Array();
  private readonly positions = [[-0.125, -0.125], [-0.125, 0.125], [0.125, -0.125], [0.125, 0.125]] as const;

  constructor() {
    const parts: THREE.BufferGeometry[] = [];
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: number, rotation = 0) => {
      const g = new THREE.BoxGeometry(w, h, d);
      g.rotateY(rotation); g.translate(x, y, z);
      const c = new THREE.Color(color), count = g.getAttribute('position').count;
      const colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) { colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3)); parts.push(g);
    };
    box(0.13, 0.045, 0.16, 0, 0, 0, 0x38414a);
    box(0.035, 0.018, 0.32, 0, 0, 0, 0x27323a, Math.PI / 4);
    box(0.035, 0.018, 0.32, 0, 0, 0, 0x27323a, -Math.PI / 4);
    this.cameraStart = parts.reduce((total, part) => total + part.getAttribute('position').count, 0);
    box(0.055, 0.04, 0.045, 0, -0.04, 0.065, 0x192129);
    this.cameraPositions = new Float32Array(parts[parts.length - 1].getAttribute('position').array);
    this.cameraNormals = new Float32Array(parts[parts.length - 1].getAttribute('normal').array);

    const merged = mergeGeometries(parts);
    if (!merged) throw new Error('Unable to build drone frame');
    this.bodyGeometry = merged;
    parts.forEach(part => part.dispose());
    this.root.add(new THREE.Mesh(this.bodyGeometry, this.bodyMaterial));
    parts.length = 0;
    box(0.014, 0.012, 0.014, 0.125, 0.015, 0.125, 0xff3333);
    box(0.014, 0.012, 0.014, -0.125, 0.015, 0.125, 0x33ff66);
    const lights = mergeGeometries(parts);
    if (!lights) throw new Error('Unable to build drone lights');
    this.lightGeometry = lights;
    parts.forEach(part => part.dispose());
    this.root.add(new THREE.Mesh(this.lightGeometry, this.lightMaterial));
    this.blades = new THREE.BoxGeometry(0.18, 0.002, 0.012);
    this.discs = new THREE.CircleGeometry(0.09, 16);
    this.discs.rotateX(-Math.PI / 2);
    this.rotors = new THREE.InstancedMesh(this.blades, this.rotorMaterial, 4);
    this.root.add(this.rotors);
    this.update(0, { yaw: 0, pitch: 0, roll: 0, rotorSpeed: 0 });
  }

  update(dt: number, state: DroneVisualState): void {
    this.root.rotation.set(state.pitch, state.yaw, state.roll, 'YXZ');
    const pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, state.cameraPitch ?? 0));
    const sin = Math.sin(pitch), cos = Math.cos(pitch);
    const positions = this.bodyGeometry.getAttribute('position');
    const normals = this.bodyGeometry.getAttribute('normal');
    for (let i = 0; i < this.cameraPositions.length / 3; i++) {
      const x = this.cameraPositions[i * 3], y = this.cameraPositions[i * 3 + 1] + 0.025, z = this.cameraPositions[i * 3 + 2] - 0.055;
      const nx = this.cameraNormals[i * 3], ny = this.cameraNormals[i * 3 + 1], nz = this.cameraNormals[i * 3 + 2];
      positions.setXYZ(this.cameraStart + i, x, y * cos - z * sin - 0.025, y * sin + z * cos + 0.055);
      normals.setXYZ(this.cameraStart + i, nx, ny * cos - nz * sin, ny * sin + nz * cos);
    }
    positions.needsUpdate = true; normals.needsUpdate = true;
    this.angle += Math.max(0, Number.isFinite(dt) ? dt : 0) * (Number.isFinite(state.rotorSpeed) ? state.rotorSpeed : 0);
    this.rotors.geometry = state.rotorSpeed >= 40 ? this.discs : this.blades;
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < this.positions.length; i++) {
      const [x, z] = this.positions[i];
      matrix.makeRotationY(this.angle * (i % 2 ? -1 : 1));
      matrix.setPosition(x, 0.025, z);
      this.rotors.setMatrixAt(i, matrix);
    }
    this.rotors.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.bodyGeometry.dispose(); this.blades.dispose(); this.discs.dispose();
    this.lightGeometry.dispose(); this.lightMaterial.dispose();
    this.bodyMaterial.dispose(); this.rotorMaterial.dispose();
  }
}
