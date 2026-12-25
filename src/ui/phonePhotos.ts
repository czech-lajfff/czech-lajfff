import { LANDMARKS, isGameplayTarget, type Landmark } from '../data/landmarks';

/** Fotopas vede jen hratelné cíle; památky mimo hru (noGameplayTarget) se do něj nepočítají. */
export function photoPassLandmarks(): Landmark[] {
  return LANDMARKS.filter(isGameplayTarget);
}

/** Počet vyfocených hratelných cílů; staré nebo vyřazené identity v `taken` se ignorují. */
export function photoPassDone(targets: readonly Landmark[], taken: ReadonlySet<string>): number {
  return targets.reduce((done, landmark) => done + Number(taken.has(landmark.id)), 0);
}
