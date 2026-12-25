/** Floor elevations of the three broad choir steps in the pocket cathedral. */
export const VIT_CHOIR_LANDINGS = [
  { x0: -8.5, x1: 8.5, z0: -23, z1: -18, height: 0.24 },
  { x0: -7, x1: 7, z0: -24.6, z1: -20.6, height: 0.48 },
  { x0: -5, x1: 5, z0: -25.9, z1: -22.9, height: 0.72 },
] as const;

/** Highest walkable choir landing at a point; elsewhere the nave floor remains at zero. */
export function vitCathedralGroundAt(x: number, z: number): number {
  let height = 0;
  for (const landing of VIT_CHOIR_LANDINGS) {
    if (x >= landing.x0 && x <= landing.x1 && z >= landing.z0 && z <= landing.z1) {
      height = Math.max(height, landing.height);
    }
  }
  return height;
}
