import { mulberry32, pointInRing } from '../core/util';
import type { AreaKind } from '../data/types';
import { bboxOf } from './spatial';
import type { TreeArrays } from '../world/workerProtocol';

export interface TreePerch {
  x: number;
  z: number;
  y: number;
  height: number;
  yaw: number;
}

export interface HedgehogArea {
  id: number;
  k: AreaKind;
  p: ArrayLike<number>;
  holes?: ArrayLike<number>[];
}

/** Jeden opakovatelný bod uvnitř skutečné parkové plochy, nikdy v její díře. */
export function hedgehogPoint(area: HedgehogArea): { x: number; z: number } | undefined {
  if (area.k !== 'park') return undefined;
  const [x0, z0, x1, z1] = bboxOf(area.p);
  if (x1 - x0 < 5 || z1 - z0 < 5) return undefined;
  const random = mulberry32(area.id ^ 0x4a9e31);
  for (let attempt = 0; attempt < 32; attempt++) {
    const x = x0 + (0.12 + random() * 0.76) * (x1 - x0);
    const z = z0 + (0.12 + random() * 0.76) * (z1 - z0);
    if (pointInRing(x, z, area.p) && !area.holes?.some((hole) => pointInRing(x, z, hole))) return { x, z };
  }
  return undefined;
}

/** Nejbližší skutečný kmen v modelovém parku; stromové instance pocházejí z téže dávky jako vykreslený porost. */
export function squirrelPerch(
  trees: TreeArrays | null | undefined,
  areas: readonly HedgehogArea[],
  targetX: number,
  targetZ: number,
  maxDistance = 32,
): TreePerch | undefined {
  if (!trees) return undefined;
  let best = maxDistance * maxDistance;
  let result: TreePerch | undefined;
  for (let i = 0; i < trees.count; i++) {
    const m = i * 16,
      info = i * 3,
      x = trees.matrices[m + 12],
      y = trees.matrices[m + 13],
      z = trees.matrices[m + 14],
      height = trees.infos[info + 2],
      dx = x - targetX,
      dz = z - targetZ,
      d2 = dx * dx + dz * dz;
    if (height < 4 || d2 >= best) continue;
    let inPark = false;
    for (const area of areas) {
      if (area.k !== 'park' && area.k !== 'forest') continue;
      if (!pointInRing(x, z, area.p) || area.holes?.some((hole) => pointInRing(x, z, hole))) continue;
      inPark = true;
      break;
    }
    if (!inPark) continue;
    best = d2;
    // Směřuje do parku, tedy přibližně k modelovému pozorovacímu bodu.
    result = { x, z, y, height, yaw: Math.atan2(targetX - x, targetZ - z) };
  }
  return result;
}
