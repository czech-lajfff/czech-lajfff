import * as THREE from 'three';
import { packLodNormals, packLodPositions, type Buildings } from '../world/Buildings';
import type { WarmupMaterial } from './shaderWarmup';

/** Bloky vzniknou až po loadFar. Pro každý režim světla potřebují tři programy:
 * LOD2/3 s výchozím RGB a LOD1 s RGBA (maska oken) bez prolnutí i s ním.
 * Počet složek barvy mění klíč programu i při stejném materiálu. */
export function lodWarmupMaterials(buildings: Buildings): WarmupMaterial[] {
  // Stejné atributy jako v Buildings.lodGeometry; trojúhelník doplní shaderWarmup.
  const lod1 = packLodPositions(packLodNormals(new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute([], 3))
    .setAttribute('normal', new THREE.Float32BufferAttribute([], 3))
    .setAttribute('color', new THREE.Uint8BufferAttribute([], 4, true))
    .setAttribute('lodDoor', new THREE.Int8BufferAttribute([], 1))));
  return [
    { material: buildings.lodMaterial, kind: 'batched', receiveShadow: true },
    { material: buildings.lodMaterial, kind: 'batched', receiveShadow: true, geometry: lod1 },
    { material: buildings.fadingLodMaterial, kind: 'batched', receiveShadow: true, geometry: lod1 },
    { material: buildings.fadingMaterial, kind: 'mesh', receiveShadow: true },
  ];
}
