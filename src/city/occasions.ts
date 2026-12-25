// Proč je chodec venku, podle místa a chvíle: večer u divadla a koncertní síně společensky, na Královské cestě hosté města,
// v parku ležérně, v pracovní dny v centru lidé z kanceláří. Losuje se jen ze semínka, takže se po převlečení nemění.
import { toLocal } from '../geo/proj';
import { occasionAt, type Occasion } from '../people/wear';

/** velké scény v centru: Národní divadlo, Stavovské divadlo, Státní opera, Rudolfinum, Obecní dům */
export const STAGES: readonly (readonly [number, number])[] = ([[50.0811, 14.4137], [50.0859, 14.4234], [50.0804, 14.4331], [50.0899, 14.4154], [50.0878, 14.4281]] as const).map(([lat, lon]) => toLocal(lat, lon));
export const stageDistance = (x: number, z: number): number => Math.min(...STAGES.map(([a, b]) => Math.hypot(a - x, b - z)));

export interface PlaceNow { park: boolean; royal: boolean; core: boolean; running: boolean; dayOff: boolean; hour: number }
export const pedOccasion = (seed: number, x: number, z: number, now: PlaceNow): Occasion =>
  occasionAt({ ...now, stage: now.hour >= 18 && now.hour < 23 ? stageDistance(x, z) : undefined }, seed);
