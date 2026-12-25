/** Intenzita procedurálních asfaltových vysprávek. Mají dodat drobnou kresbu, ne vypadat jako díra v povrchu. */
export const ROAD_REPAIR_FILL = 0.1;
export const ROAD_REPAIR_SEAM = 0.1;

/** Nejtmavší násobek barvy asfaltu při plném překryvu záplaty i spáry. */
export function roadRepairTone(repaired: number, seam: number): number {
  const fill = Math.max(0, Math.min(1, repaired));
  const joint = Math.max(0, Math.min(1, seam));
  return 1 - ROAD_REPAIR_FILL * fill - ROAD_REPAIR_SEAM * joint;
}
