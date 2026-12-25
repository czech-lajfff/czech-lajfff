import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, cyl } from '../physics/propModels';
import type { MergeMesh } from './StreetFurniture';
import { BENCH_SURFACE_Y, PARALLEL_BAR_HEIGHT, PULLUP_STATIONS, type FitnessEquipmentKind } from './outdoorFitnessLayout';

const METAL = '#59666b', HIGHLIGHT = '#879194', RUBBER = '#343b3e', WOOD = '#80694b';

function horizontalTube(length: number, radius: number, x: number, y: number, z: number, color = HIGHLIGHT): THREE.BufferGeometry {
  const g = cyl(radius, radius, length, 8, 0, 0, 0, color);
  g.rotateZ(Math.PI / 2);
  g.translate(x, y, z);
  return g;
}

function depthTube(length: number, radius: number, x: number, y: number, z: number, color = HIGHLIGHT): THREE.BufferGeometry {
  const g = cyl(radius, radius, length, 8, 0, 0, 0, color);
  g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return g;
}

function model(parts: THREE.BufferGeometry[]): MergeMesh {
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  const pos = g.getAttribute('position').array as Float32Array;
  return { pos, nrm: g.getAttribute('normal').array as Float32Array,
    col: g.getAttribute('color').array as Float32Array, verts: pos.length / 3 };
}

function pullupBars(): MergeMesh {
  const parts: THREE.BufferGeometry[] = [];
  for (const station of PULLUP_STATIONS) {
    for (const x of [-0.64, 0.64]) {
      parts.push(box(0.22, 0.07, 0.22, x, 0.035, station.z, RUBBER));
      const postHeight = station.height + 0.035;
      parts.push(cyl(0.055, 0.055, postHeight, 8, x, postHeight / 2, station.z, METAL));
    }
    parts.push(horizontalTube(1.34, 0.035, 0, station.height, station.z));
  }
  // Tři rovnoběžné hrazdy vedle sebe v různých výškách; každá má vlastní dvojici stojek.
  return model(parts);
}

function parallelBars(): MergeMesh {
  const parts: THREE.BufferGeometry[] = [];
  for (const x of [-0.5, 0.5]) {
    for (const z of [-0.78, 0.78]) {
      parts.push(box(0.22, 0.055, 0.22, x, 0.028, z, RUBBER));
      parts.push(cyl(0.05, 0.05, PARALLEL_BAR_HEIGHT, 8, x, PARALLEL_BAR_HEIGHT / 2, z, METAL));
    }
    parts.push(depthTube(1.72, 0.035, x, PARALLEL_BAR_HEIGHT, 0));
  }
  return model(parts);
}

function exerciseBench(): MergeMesh {
  const parts: THREE.BufferGeometry[] = [];
  // Nízká lavice na cviky břicha a zad; čtyři odsazené nohy nechávají chodidlům volný prostor.
  for (const x of [-0.3, 0.3]) for (const z of [-0.58, 0.58]) {
    parts.push(box(0.08, 0.47, 0.08, x, 0.235, z, METAL));
    parts.push(box(0.12, 0.065, 0.18, x, 0.5, z, WOOD));
  }
  parts.push(box(0.64, 0.065, 0.96, 0, 0.5, 0, WOOD));
  parts.push(box(0.7, 0.045, 1.82, 0, BENCH_SURFACE_Y - 0.0225, 0, RUBBER));
  // Nízká příčná opora u nohou, kam lze bezpečně zachytit paty.
  parts.push(depthTube(0.58, 0.025, 0, 0.66, 0.83, METAL));
  return model(parts);
}

export const FITNESS_MODELS: Record<FitnessEquipmentKind, MergeMesh> = {
  pullupBars: pullupBars(),
  parallelBars: parallelBars(),
  fitnessBench: exerciseBench(),
};
