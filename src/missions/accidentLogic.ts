import type { Point } from './MissionRunner';

/** Lehká nehoda dvou vozů bez zranění, kterou zajišťuje hlídka (#194). */
export interface AccidentCase {
  id: 'distance' | 'reverse' | 'alcohol';
  fault: 'front' | 'rear';
  measure: 'fine' | 'report';
}

export const ACCIDENTS: readonly AccidentCase[] = [
  { id: 'distance', fault: 'rear', measure: 'fine' },
  { id: 'reverse', fault: 'front', measure: 'fine' },
  { id: 'alcohol', fault: 'rear', measure: 'report' },
];

export const accidentCase = (seed: number): AccidentCase => ACCIDENTS[(seed >>> 0) % ACCIDENTS.length];

export type AccidentStep = 'drive' | 'cones' | 'drivers' | 'photos' | 'leave' | 'collect';

/** Místo v souřadnicích nehody: x vlevo od směru jízdy, z dopředu; vozy stojí v pravém pruhu. */
export interface AccidentLayout {
  cars: readonly [front: Point, rear: Point];
  drivers: readonly [front: Point, rear: Point];
  cones: readonly Point[];
  photos: readonly Point[];
  /** co auta objíždějí: střed a délka včetně kuželů */
  zone: Point & { length: number; width: number };
}

/** `lane` = vzdálenost středu pravého pruhu od osy silnice, `half` = polovina šířky vozovky. */
export function accidentLayout(lane: number, half: number): AccidentLayout {
  const x = -lane, edge = x + 1.5;
  return {
    cars: [{ x, z: 2.35 }, { x, z: -2.35 }],
    drivers: [{ x: -half - 1.1, z: 2.6 }, { x: -half - 1.1, z: -2.6 }],
    // Od okraje šikmo k ose silnice, aby řidiče odvedly do volného pruhu včas.
    cones: [{ x: x - 0.7, z: -19 }, { x: x + 0.4, z: -14 }, { x: edge, z: -9 }, { x: edge, z: 7 }],
    photos: [{ x, z: -8 }, { x: -half - 0.9, z: -5.4 }, { x: -half - 0.9, z: 5.4 }, { x, z: 8 }],
    zone: { x, z: -6, length: 28, width: 2.6 },
  };
}

export const toWorld = (p: Point, at: Point & { heading: number }): Point => ({
  x: at.x + Math.cos(at.heading) * p.x + Math.sin(at.heading) * p.z, z: at.z - Math.sin(at.heading) * p.x + Math.cos(at.heading) * p.z,
});

/** Hvězdy: chyba v posouzení viny nebo opatření a vůz bez majáků za nehodou po jedné. */
export const accidentStars = (mistakes: number, covered: boolean): number => Math.max(1, 5 - mistakes - (covered ? 0 : 1));
