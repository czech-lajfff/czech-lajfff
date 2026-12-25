// Pochozí podlahy vlastních modelů památek (`TowerKit.floor`): terasy, otevřené haly a schody nad terénem.
import { pointInRing } from '../core/util';

export interface FloorFrame { c: readonly [number, number]; a: number }

/** Dotaz na výšku podlahy v bodě světa; mimo obálku modelu skončí po dvou porovnáních. */
export function landmarkFloors(floors: readonly { p: number[]; y: number }[], frame: FloorFrame, origin: number): (x: number, z: number) => number | undefined {
  const cos = Math.cos(frame.a), sin = Math.sin(frame.a), [cx, cz] = frame.c;
  let reach = 0;
  for (const f of floors) for (let i = 0; i < f.p.length; i += 2) reach = Math.max(reach, Math.hypot(f.p[i], f.p[i + 1]));
  return (x, z) => {
    const dx = x - cx, dz = z - cz;
    if (Math.abs(dx) > reach || Math.abs(dz) > reach) return undefined;
    const u = dx * cos + dz * sin, v = -dx * sin + dz * cos;
    let best: number | undefined;
    for (const f of floors) if ((best === undefined || f.y > best) && pointInRing(u, v, f.p)) best = f.y;
    return best === undefined ? undefined : origin + best;
  };
}
