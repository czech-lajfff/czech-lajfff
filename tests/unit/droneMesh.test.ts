import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { DroneMesh } from '../../src/vehicles/droneMesh';

describe('drone mesh', () => {
  it('fits a compact quadcopter in three draw calls and disposes resources', () => {
    const drone = new DroneMesh();
    const box = new THREE.Box3().setFromObject(drone.root), size = box.getSize(new THREE.Vector3());
    expect(size.x).toBeLessThan(0.45); expect(size.z).toBeLessThan(0.45);
    expect(size.x).toBeGreaterThan(0.3);
    const meshes: THREE.Mesh[] = [];
    drone.root.traverse(object => { if (object instanceof THREE.Mesh) meshes.push(object); });
    expect(meshes).toHaveLength(3);
    const triangles = meshes.reduce((sum, mesh) => sum + (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3 * (mesh instanceof THREE.InstancedMesh ? mesh.count : 1), 0);
    expect(triangles).toBeLessThanOrEqual(3000);
    const disposed = meshes.map(mesh => vi.spyOn(mesh.geometry, 'dispose'));
    drone.dispose();
    disposed.forEach(spy => expect(spy).toHaveBeenCalledOnce());
  });
  it('uses a disc at high speed and turns the airframe', () => {
    const drone = new DroneMesh();
    const rotors = drone.root.children.find(child => child instanceof THREE.InstancedMesh);
    expect(rotors).toBeInstanceOf(THREE.InstancedMesh);
    const blades = (rotors as THREE.InstancedMesh).geometry;
    drone.update(0.1, { yaw: 1, pitch: 0.2, roll: -0.3, rotorSpeed: 50 });
    expect((rotors as THREE.InstancedMesh).geometry).not.toBe(blades);
    expect(drone.root.rotation.y).toBeCloseTo(1);
    drone.dispose();
  });
});
