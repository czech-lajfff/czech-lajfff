import type { SportGate, SportPosition, SportRoute } from '../missions/sportRun';
import { toLocal } from '../geo/proj';
import type { ParkourCourseCode } from './parkourCode';

export interface FixedParkourCourse {
  readonly id: string;
  readonly nameKey: 'parkour.course.letna' | 'parkour.course.naplavka' | 'parkour.course.vysehrad' | 'parkour.course.kampa';
  readonly placeKey: 'parkour.place.letna' | 'parkour.place.naplavka' | 'parkour.place.vysehrad' | 'parkour.place.kampa';
  /** Attempt start; remaining points are gate centres following the mapped OSM path. */
  readonly points: readonly (readonly [number, number])[];
  readonly width: number;
}

/** Gate locations follow public paths in the local OSM extract, not lawns or the river. */
export const FIXED_PARKOUR_COURSES: readonly FixedParkourCourse[] = [
  {
    id: 'letna-promenada', nameKey: 'parkour.course.letna', placeKey: 'parkour.place.letna', width: 3.2,
    // Letná promenade, pedestrian/cycleway section around 50.0980° N, 14.419° E.
    points: [
      [50.0979578, 14.4184791], [50.0980068, 14.4188057], [50.0980558, 14.4191323],
      [50.0981047, 14.4194589], [50.0981292, 14.4196222], [50.0980668, 14.4198195], [50.0978562, 14.4198923],
    ],
  },
  {
    id: 'naplavka-schody', nameKey: 'parkour.course.naplavka', placeKey: 'parkour.place.naplavka', width: 2.4,
    // A short ascent on public stairs by the embankment wall, not a run along G50's waterfront course.
    points: [
      [50.0738444, 14.4137351], [50.0737800, 14.4137390], [50.0737103, 14.4137439],
      [50.0736490, 14.4137470], [50.0735819, 14.4137501],
    ],
  },
  {
    id: 'vysehrad-hradbami', nameKey: 'parkour.course.vysehrad', placeKey: 'parkour.place.vysehrad', width: 3.0,
    // Public pedestrian path through the fortress grounds, from the northwest to the eastern exit.
    points: [
      [50.0648311, 14.4170938], [50.0647741, 14.4172723], [50.0647121, 14.4175728],
      [50.0646819, 14.4179893], [50.0646515, 14.4184058], [50.0645645, 14.4187365],
      [50.0643716, 14.4188878], [50.0642755, 14.4190522], [50.0642179, 14.4194617],
    ],
  },
  {
    id: 'kampa-schody', nameKey: 'parkour.course.kampa', placeKey: 'parkour.place.kampa', width: 2.6,
    // Lower flight of the OSM Kampa staircase (25 steps), from its start to the landing.
    points: [
      [50.0867768, 14.4087245], [50.0867893, 14.4086658], [50.0868018, 14.4086070],
      [50.0868102, 14.4085678], [50.0868185, 14.4085287],
    ],
  },
];

export interface BuiltParkourCourse extends ParkourCourseCode {
  readonly id: string;
  readonly nameKey: FixedParkourCourse['nameKey'];
  readonly placeKey: FixedParkourCourse['placeKey'];
  readonly route: SportRoute;
}

/** Read surface elevations at runtime so courses match the terrain model, bridge decks, and steps. */
export function buildFixedParkourCourse(
  definition: FixedParkourCourse,
  groundAt: (x: number, z: number) => number,
): BuiltParkourCourse {
  const points = definition.points.map(([lat, lon]) => {
    const [x, z] = toLocal(lat, lon);
    return { x, z, y: groundAt(x, z) };
  });
  const start = points[0];
  const gates = points.slice(1).map((point, i) => gateAlong(points[i], point, definition.width));
  return {
    id: definition.id, nameKey: definition.nameKey, placeKey: definition.placeKey, start, gates,
    route: { id: definition.id, discipline: 'parkour', gates, maxStep: 8 },
  };
}

export function gateAtPosition(position: SportPosition, heading: number, groundY: number, width = 2.2): SportGate {
  const halfX = Math.cos(heading) * width / 2;
  const halfZ = -Math.sin(heading) * width / 2;
  return {
    a: { x: position.x - halfX, z: position.z - halfZ },
    b: { x: position.x + halfX, z: position.z + halfZ },
    minY: groundY - 0.15,
    maxY: groundY + 2.35,
  };
}

function gateAlong(from: SportPosition, to: SportPosition, width: number): SportGate {
  const heading = Math.atan2(to.x - from.x, to.z - from.z);
  const halfX = Math.cos(heading) * width / 2;
  const halfZ = -Math.sin(heading) * width / 2;
  return {
    a: { x: to.x - halfX, z: to.z - halfZ },
    b: { x: to.x + halfX, z: to.z + halfZ },
    minY: to.y - 0.15,
    maxY: to.y + 2.35,
  };
}
