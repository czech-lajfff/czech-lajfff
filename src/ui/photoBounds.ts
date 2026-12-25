import type { Vector3 } from 'three';

/** Po zvednutí nad povrch může být kandidát mimo kouli. Na takový svah kameru nepustíme. */
export function limitPhotoPosition(previous: Vector3, candidate: Vector3, player: Vector3,
  ground: { y: number; level: number; water: boolean }): void {
  candidate.y = Math.max(candidate.y, ground.y + 0.5, ground.water ? ground.level + 0.35 : -Infinity);
  if (candidate.distanceToSquared(player) <= 900 + 1e-8) previous.copy(candidate);
}
