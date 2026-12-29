import { CellSet, nearestPoiFacingSide, walksOut } from '../activities/placesDoor';
import { roadsNearDoor } from '../activities/doorRoads';
import { outsideRoad } from '../city/rainCover';
import type { CameraBox } from '../player/cameraObstruction';
import type { Collision } from '../world/Collision';
import type { WorldStream } from '../world/WorldStream';
import { nearestDrawnDoor, type DrawnDoor } from '../world/doorFronts';

type Point = { x: number; z: number };
export type ExitPoint = Point & { heightHint: number; heading?: number };
type Street = Pick<Collision, 'groundAt' | 'inside' | 'resolve' | 'blocksExit'>;
type Tiles = ReturnType<WorldStream['tilesNear']>;

function facade(tiles: Tiles, door: Point): DrawnDoor | undefined {
  let nearest: DrawnDoor | undefined, distance = 3;
  for (const tile of tiles) {
    const drawn = nearestDrawnDoor(tile.doorFronts, door.x, door.z);
    if (drawn) return drawn;
    for (const b of tile.infos ?? []) {
      if (b.rec.minH) continue;
      const side = nearestPoiFacingSide(b.rec.p, door.x, door.z, 0);
      if (side && side.distance < distance) { distance = side.distance; nearest = side; }
    }
  }
  return nearest;
}

export function clearExit(c: Street, from: ExitPoint, p: ExitPoint): boolean {
  const { x, z, heightHint: y } = p;
  const g = c.groundAt(x, z, y);
  return !g.water && Math.abs(g.y - from.heightHint) <= 1.2 && Math.abs(g.y - y) < .1 &&
    !c.inside(x, z, y + .4) && !c.resolve(x, z, .35, y, 1.8).hit &&
    !c.blocksExit({ ...from, y: from.heightHint }, { x, z, y });
}

/** Přednost má místo vstupu na chodníku. Na vozovce jen těsně u fasády.
 * Výsledek souvislé cesty sdílí pouze kandidáti tohoto vchodu. */
export function* doorExits(c: Street, world: Pick<WorldStream, 'tilesNear'>, door: Point, from: ExitPoint): Generator<void, ExitPoint[]> {
  const tiles = world.tilesNear(door.x, door.z, 25);
  const roads = roadsNearDoor(tiles, door, 4);
  const offRoad = (p: Point) => roads.every(r => outsideRoad(p, r.p, r.w / 2));
  const near = (p: Point) => Math.hypot(p.x - door.x, p.z - door.z) <= 3;
  const court = new CellSet(), street = new CellSet();
  const stand = (x: number, z: number, y: number) => {
    const g = c.groundAt(x, z, y + .6);
    return g.water || Math.abs(g.y - y) > .6 || c.resolve(x, z, .35, g.y).hit ? null : g.y;
  };
  const walk = (p: ExitPoint) => walksOut(stand, p.x, p.z, p.heightHint, court, street);
  const result: ExitPoint[] = [];
  if (near(from) && offRoad(from) && clearExit(c, from, from) && (yield* walk(from))) result.push(from);
  for (let ring = 0; !result.length && ring <= 30; ring++) {
    const radius = ring / 10, count = Math.max(1, Math.ceil(radius * 40));
    for (let i = 0; i < count; i++) {
      if (i % 8 === 0) yield;
      const angle = i * 2 * Math.PI / count;
      const x = door.x + radius * Math.cos(angle), z = door.z + radius * Math.sin(angle);
      if (!offRoad({ x, z })) continue;
      const p = { x, z, heightHint: c.groundAt(x, z, from.heightHint).y };
      if (clearExit(c, from, p) && (yield* walk(p))) { result.push(p); break; }
    }
  }
  const wall = facade(tiles, door);
  if (!wall) return result;
  const { nx, nz } = wall;
  for (let i = 0; i <= 30; i++) for (const side of i ? [i / 10, -i / 10] : [0]) {
    yield;
    for (const depth of [.7, .6, .8]) {
      const x = wall.x + depth * nx + side * nz, z = wall.z + depth * nz - side * nx;
      const p = { x, z, heightHint: c.groundAt(x, z, from.heightHint).y, heading: Math.atan2(nx, nz) };
      if (!near(p) || !clearExit(c, from, p) || !(yield* walk(p))) continue;
      result.push(p);
      break;
    }
  }
  return result;
}

export function occupiedExit(p: ExitPoint, boxes: readonly CameraBox[]): boolean {
  return boxes.some(b => {
    if (b.top < p.heightHint || b.bottom > p.heightHint + 1.8) return false;
    const dx = p.x - b.x, dz = p.z - b.z, co = Math.cos(b.heading), si = Math.sin(b.heading);
    return Math.abs(dx * co - dz * si) < b.width / 2 + .35 && Math.abs(dx * si + dz * co) < b.length / 2 + .35;
  });
}

/** Příprava probíhá během návštěvy. Po každé milisekundě vrátí řízení vykreslování. */
export async function prepareExits(job: Generator<void, ExitPoint[]>, active: () => boolean): Promise<ExitPoint[]> {
  while (active()) {
    const end = performance.now() + 1;
    do {
      const step = job.next();
      if (step.done) return step.value;
    } while (performance.now() < end);
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  }
  return [];
}

export async function availableExit(points: ExitPoint[], free: (p: ExitPoint) => boolean, advance?: (dt: number) => void): Promise<ExitPoint | undefined> {
  if (!points.length) return;
  let last = performance.now();
  const until = last + 2000;
  while (!free(points[0])) {
    const left = until - performance.now();
    if (left <= 0) return points.find(free);
    await new Promise(resolve => setTimeout(resolve, Math.min(33, left)));
    const now = Math.min(until, performance.now());
    advance?.(Math.min(.05, (now - last) / 1000));
    last = now;
  }
  return points[0];
}
