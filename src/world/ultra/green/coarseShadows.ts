// Blízká a střední mapa zjednoduší jen nejpodrobnější stromy, vzdálená používá všude poslední úroveň.
// Po dobu sestavení stínového seznamu dávky ukazují podrobné geometrie na rozsahy
// hrubších; hlavní průchod, instance ani příznaky dávky se nemění a práce nezávisí na počtu stromů.
import * as THREE from 'three';
import { cascades } from '../../../render/nearShadow';

/** Oba seznamy: id podrobné geometrie, id hrubší, …; smí za běhu přibývat */
export function coarseShadows(mesh: THREE.BatchedMesh, coarse: readonly number[], distant: readonly number[]): void {
  const info = (mesh as unknown as { _geometryInfo: unknown[] })._geometryInfo, kept: unknown[] = [];
  mesh.onBeforeShadow = (...args) => {
    const pairs = args[3] === cascades.far?.camera ? distant : coarse;
    for (let i = 0; i < pairs.length; i += 2) { kept[i / 2] = info[pairs[i]]; info[pairs[i]] = info[pairs[i + 1]]; }
    // náhrada multi_draw mění metodu na prototypu, proto se bere až teď
    try { THREE.BatchedMesh.prototype.onBeforeShadow.apply(mesh, args); } finally {
      for (let i = 0; i < pairs.length; i += 2) info[pairs[i]] = kept[i / 2];
    }
  };
}
