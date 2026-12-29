// Geometrie, které by kamera nahrála na kartu při nejbližším snímku (jako three.js: viditelné, ve vrstvě kamery
// a v záběru). Úvod Ultra je pošle po částech ještě před prvním snímkem, jinak jdou všechny v jediné úloze (#1712).
import * as THREE from 'three';

/** jen prosté atributy s daty: prokládané a předem nahrané (core/gradualBatch.ts) umí po částech nahrát jiný kód */
const plain = (g: THREE.BufferGeometry): boolean => [...Object.values(g.attributes), ...(g.index ? [g.index] : [])]
  .every((a) => (a as THREE.BufferAttribute).isBufferAttribute === true);

export function drawnGeometries(scene: THREE.Object3D, camera: THREE.Camera): THREE.BufferGeometry[] {
  camera.updateMatrixWorld();
  scene.updateMatrixWorld();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const found = new Set<THREE.BufferGeometry>();
  scene.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!(mesh.isMesh || (o as THREE.Line).isLine || (o as THREE.Points).isPoints) || !o.layers.test(camera.layers)) return;
    const material = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (!material.some((m) => m.visible) || (o.frustumCulled && !frustum.intersectsObject(mesh)) || !plain(mesh.geometry)) return;
    found.add(mesh.geometry);
  });
  return [...found];
}
