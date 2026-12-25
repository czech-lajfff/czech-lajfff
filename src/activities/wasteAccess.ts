import type { Point } from '../missions/MissionRunner';

export interface WasteAccess {
  anchor: Point;
  foot?: Point;
  drive?: Point;
  way?: number;
}

export interface WasteAccessPoint {
  id: string;
  foot: Point;
  drive: Point;
  way?: number;
}

const idOf = (x: number, z: number) => `${x}:${z}`;
const finite = ({ x, z }: Point) => Number.isFinite(x) && Number.isFinite(z);

/** Napojení doplňuje bod z dlaždice. Každé ověřené stanoviště vytvoří jeden cíl i v případě několika blízkých uzlů OSM. */
export function wasteAccessPoints(anchors: readonly (readonly number[])[], access: readonly WasteAccess[]): WasteAccessPoint[] {
  const valid = anchors.filter(([x, z, h]) => [x, z, h].every(Number.isFinite));
  const keys = new Set(valid.map(([x, z]) => idOf(x, z)));
  const verified = new Map<string, Required<WasteAccess>>();
  for (const { anchor, foot, drive, way } of access) {
    const id = idOf(anchor.x, anchor.z);
    if (keys.has(id) && foot && finite(foot) && drive && finite(drive) && way !== undefined && Number.isSafeInteger(way) && way > 0) {
      verified.set(id, { anchor, foot, drive, way });
    }
  }
  const footprints = [...verified.values()];

  const points = new Map<string, WasteAccessPoint>();
  for (const [x, z, h] of valid) {
    const id = idOf(x, z);
    const entry = verified.get(id);
    if (entry) {
      points.set(id, { id, foot: entry.foot, drive: entry.drive, way: entry.way });
    } else if (!footprints.some(({ anchor }) => Math.hypot(anchor.x - x, anchor.z - z) <= 4)) {
      points.set(id, { id, foot: { x: x + 1.55 * Math.sin(h), z: z + 1.55 * Math.cos(h) }, drive: { x, z } });
    }
  }
  return [...points.values()];
}

/** Přistavená nádoba stojí před kontejnery na straně, odkud přijede vůz; u samé vozovky zůstane na druhé. */
export function towardRoad(foot: Point, anchor: Point, road: Point): Point {
  const dx = road.x - anchor.x, dz = road.z - anchor.z;
  if (Math.hypot(dx, dz) < 3.5 || (foot.x - anchor.x) * dx + (foot.z - anchor.z) * dz >= 0) return foot;
  return { x: 2 * anchor.x - foot.x, z: 2 * anchor.z - foot.z };
}
