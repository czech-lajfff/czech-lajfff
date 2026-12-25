export interface FaunaPosition {
  x: number;
  y: number;
  z: number;
}

export interface FaunaThreatRadii {
  player: number;
  dog: number;
  car: number;
  vertical: number;
}

export const DEFAULT_FAUNA_THREAT_RADII: Readonly<FaunaThreatRadii> = {
  player: 3.8,
  dog: 3.8,
  car: 7,
  vertical: 3,
};

/** Vrátí nejbližší hrozbu v dosahu. Zvířata nejsou kolizní objekty; na kontakt reagují únikem. */
export function nearestFaunaThreat(
  subject: FaunaPosition,
  player: FaunaPosition,
  dogs: readonly FaunaPosition[] = [],
  cars: readonly FaunaPosition[] = [],
  radii: Readonly<FaunaThreatRadii> = DEFAULT_FAUNA_THREAT_RADII,
): FaunaPosition | undefined {
  let best = Infinity;
  let nearest: FaunaPosition | undefined;
  const playerDx = player.x - subject.x,
    playerDz = player.z - subject.z,
    playerD2 = playerDx * playerDx + playerDz * playerDz;
  if (Math.abs(player.y - subject.y) <= radii.vertical && playerD2 < radii.player * radii.player) {
    best = playerD2;
    nearest = player;
  }
  for (const dog of dogs) {
    const dx = dog.x - subject.x,
      dz = dog.z - subject.z,
      d2 = dx * dx + dz * dz;
    if (Math.abs(dog.y - subject.y) <= radii.vertical && d2 < radii.dog * radii.dog && d2 < best) {
      best = d2;
      nearest = dog;
    }
  }
  for (const car of cars) {
    const dx = car.x - subject.x,
      dz = car.z - subject.z,
      d2 = dx * dx + dz * dz;
    if (Math.abs(car.y - subject.y) <= radii.vertical && d2 < radii.car * radii.car && d2 < best) {
      best = d2;
      nearest = car;
    }
  }
  return nearest;
}
