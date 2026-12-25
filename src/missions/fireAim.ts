import type { FacadeFirePlan } from '../world/facade';

/** Vzdálenost dopadu na rovinu od proudnice ve výšce 1,05 m. Pohled nad
 * horizont nesmí obrátit směr proudu; krajní sklony mají hratelný dosah. */
export function sprayRange(pitch: number): number {
  return Math.min(20, Math.max(1, 1.05 / Math.tan(Math.max(0.05, pitch))));
}

export interface FireAimPoint { x: number; y: number; z: number }
export interface FireFacadeAim { point: FireAimPoint; hit: boolean }

/** Intersect the view ray with the facade plane; only a lit window counts as a hit. */
export function aimFacadeWindow(
  from: FireAimPoint,
  yaw: number,
  pitch: number,
  facade: FacadeFirePlan,
  maxRange = 24,
): FireFacadeAim | null {
  if (![from.x, from.y, from.z, yaw, pitch, maxRange].every(Number.isFinite) || maxRange <= 0 || !facade.windows.length) return null;
  // A positive rig.pitch points the view down; horizontal axes match CameraRig.
  const cosPitch = Math.cos(pitch);
  const direction = { x: Math.sin(yaw) * cosPitch, y: -Math.sin(pitch), z: Math.cos(yaw) * cosPitch };
  const denominator = direction.x * facade.normal.x + direction.z * facade.normal.z;
  if (denominator >= -1e-4) return null; // Aim away from the house or nearly parallel to its wall.
  const plane = facade.windows[0];
  const distance = ((plane.x - from.x) * facade.normal.x + (plane.z - from.z) * facade.normal.z) / denominator;
  if (distance < 0.5 || distance > maxRange) return null;
  const point = {
    x: from.x + direction.x * distance,
    y: from.y + direction.y * distance,
    z: from.z + direction.z * distance,
  };
  const tangent = facade.tangent;
  const hit = facade.windows.some(window => {
    const dx = point.x - window.x, dz = point.z - window.z;
    const along = dx * tangent.x + dz * tangent.z;
    const across = dx * facade.normal.x + dz * facade.normal.z;
    return Math.abs(along) <= facade.halfWidth && Math.abs(across) <= 0.14 &&
      Math.abs(point.y - window.y) <= facade.halfHeight;
  });
  return { point, hit };
}

/** Hořící nádoba: osa, výška země a otvoru (svět). */
export interface FireVessel { x: number; z: number; base: number; mouth: number }

/** Bod v otvoru nádoby, do kterého míří proud; null, když ji mine stranou, dopadne před ní nebo ji přestřelí. */
export function aimVessel(from: FireAimPoint, yaw: number, pitch: number, vessel: FireVessel, maxRange = 20): FireAimPoint | null {
  const sx = Math.sin(yaw), sz = Math.cos(yaw), dx = vessel.x - from.x, dz = vessel.z - from.z;
  const along = dx * sx + dz * sz, aside = dx * sz - dz * sx;
  if (along < 0.5 || along > maxRange || Math.abs(aside) > 0.75) return null;
  const y = from.y - along * Math.tan(pitch);
  // Mířit se dá na nádobu i do plamenů nad ní; voda vždy skončí uvnitř.
  if (y < vessel.base - 0.35 || y > vessel.mouth + 0.7) return null;
  const inside = Math.max(-0.3, Math.min(0.3, aside));
  return { x: vessel.x - sz * (aside - inside), y: Math.min(vessel.mouth + 0.12, Math.max(vessel.mouth - 0.12, y)), z: vessel.z + sx * (aside - inside) };
}
