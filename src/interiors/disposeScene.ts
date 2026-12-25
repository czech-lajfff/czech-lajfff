import * as THREE from 'three';

/** Uvolní nesdílené geometrie a materiály scény interiéru; zdroje s userData.shared patří jinam. */
export function disposeInteriorScene(scene: THREE.Scene): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh && !(object as THREE.Line).isLine && !(object as THREE.Points).isPoints) return;
    // Instancovaný mesh může mít vlastní úklid (userData.shared); jeho geometrii uvolníme níže.
    if (object instanceof THREE.InstancedMesh && !object.userData?.shared) object.dispose();
    if ((object as THREE.BatchedMesh).isBatchedMesh && !mesh.geometry.userData.shared) (object as THREE.BatchedMesh).dispose();
    else if (mesh.geometry && !mesh.geometry.userData.shared) geometries.add(mesh.geometry);
    const material = mesh.material;
    if (!material) return;
    for (const item of Array.isArray(material) ? material : [material]) {
      if (item && !item.userData?.shared) materials.add(item);
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
}
