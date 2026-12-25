// Jediný přízemní parapet ve vnitrobloku na dlaždici. Osy a dveře jako ve shaderu fasád.
import { pointInRing } from '../core/util';
import type { BuildingRec } from '../data/types';
import { bayCount, snapFacade, wallRuns } from '../world/facade';

export function catWindow(b: BuildingRec) {
  if (!b.holes || b.minH || b.h < 6 || (b.t !== 'residential' && b.t !== 'apartments')) return;
  for (const ring of b.holes) {
    const runs = wallRuns(ring);
    for (let i = 0; i < runs.len.length; i++) {
      const j = (i + 1) % runs.len.length,
        ax = ring[2 * i],
        az = ring[2 * i + 1];
      const dx = ring[2 * j] - ax,
        dz = ring[2 * j + 1] - az,
        len = Math.hypot(dx, dz);
      if (len < 6) continue;
      const bays = bayCount(runs.len[i]),
        pitch = snapFacade(runs.len[i]) / bays;
      for (let k = Math.floor(runs.start[i] / pitch); k < bays; k++) {
        const u = (k + 0.5) * pitch - runs.start[i];
        if (u > len - 0.8) break;
        // Prostřední osa každé (i poslední neúplné) pětice je portál.
        if (u < 0.8 || k % 5 === Math.floor(Math.min(5, bays - k + (k % 5)) / 2)) continue;
        const wx = ax + (u * dx) / len,
          wz = az + (u * dz) / len;
        for (const sign of [-1, 1]) {
          const nx = (sign * dz) / len,
            nz = (-sign * dx) / len;
          // Pro seskok je třeba místo na téže straně zdi, i u konkávního dvora.
          if (![0.14, 0.5, 1, 2].every((d) => pointInRing(wx + d * nx, wz + d * nz, ring))) continue;
          return { x: wx + 0.14 * nx, z: wz + 0.14 * nz, nx, nz, ring };
        }
      }
    }
  }
}

/** Volný doskok do dvora: mezi kolmým a dvěma šikmými směry vyber ten dál od hráče. */
export function catLanding(
  x: number,
  z: number,
  nx: number,
  nz: number,
  ring: ArrayLike<number>,
  px: number,
  pz: number,
) {
  let best = -Infinity,
    landing;
  for (const side of [0, -1, 1]) {
    const k = 1.25 / Math.hypot(1, side);
    const dx = (nx + side * nz) * k,
      dz = (nz - side * nx) * k;
    if (![0.25, 0.5, 0.75, 1].every((t) => pointInRing(x + t * dx, z + t * dz, ring))) continue;
    const distance = (x + dx - px) ** 2 + (z + dz - pz) ** 2;
    if (distance > best) {
      best = distance;
      landing = { x: x + dx, z: z + dz };
    }
  }
  return landing;
}
