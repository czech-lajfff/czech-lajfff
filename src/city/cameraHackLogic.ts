/** Pure rules for fictional, temporary CCTV practice in the sports-mode phone terminal. */

export const CAMERA_HACK_RANGE = 30;
/** Game-clock seconds. This is a gameplay window, not a claim about real camera retention. */
export const CAMERA_EFFECT_DURATION = 60;
const CAMERA_WITNESS_RANGE = 65;
const CAMERA_HALF_FOV = Math.PI / 3;
const CAMERA_GRID_CELL = 520;

export type CameraKind = 'junction' | 'metro';
export type CameraState = 'active' | 'disabled' | 'loop';
export type CameraAction = 'disable' | 'loop';

export interface CameraSite {
  id: string;
  kind: CameraKind;
  x: number;
  z: number;
  /** Heading in radians; zero faces south (+z), π faces north (−z). */
  heading: number;
  targetX: number;
  targetZ: number;
  name?: string;
}

export interface CameraEffect { action: CameraAction; until: number }
export interface CameraTarget extends CameraSite { state: CameraState; remaining: number }

/** Farthest pole from its junction node (m); a junction with no free spot this close gets no camera. */
const CAMERA_REACH = 25;
/** default pole offset from the node; the four quadrants are its mirror images */
const POLE = [4, 2] as const;
/** candidate offsets around the node, nearest to the default pole first */
const POLE_SPOTS = Array.from({ length: 22 * 16 }, (_, i) => {
  const r = 4 + Math.floor(i / 16), a = (i % 16) * Math.PI / 8;
  return [Math.cos(a) * r, Math.sin(a) * r] as const;
}).filter(([x, z]) => Math.hypot(x, z) <= CAMERA_REACH).sort((a, b) => Math.hypot(a[0] - POLE[0], a[1] - POLE[1]) - Math.hypot(b[0] - POLE[0], b[1] - POLE[1]));

/**
 * Sample no more than one synthetic camera per 520 m grid cell from road-graph junctions. `free` tells whether a pole may
 * stand at a point (off every carriageway); the nearest such spot to the default one is used.
 */
export function selectJunctionCameras(
  nodes: readonly { x: number; z: number; degree: number }[], cell = CAMERA_GRID_CELL,
  free: (x: number, z: number) => boolean = () => true,
): CameraSite[] {
  const selected = new Map<string, { index: number; score: number; x: number; z: number }>();
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index];
    if (node.degree < 3 || !Number.isFinite(node.x + node.z)) continue;
    const gx = Math.floor(node.x / cell), gz = Math.floor(node.z / cell), key = `${gx}:${gz}`;
    // Prefer a well-connected junction, then the node closest to the cell centre, then stable graph order.
    const cx = (gx + 0.5) * cell, cz = (gz + 0.5) * cell;
    const score = node.degree * 1000 - Math.hypot(node.x - cx, node.z - cz);
    const old = selected.get(key);
    if (!old || score > old.score || (score === old.score && index < old.index)) selected.set(key, { index, score, x: node.x, z: node.z });
  }
  return [...selected.entries()].sort(([a], [b]) => a.localeCompare(b)).flatMap(([key, n]): CameraSite[] => {
    // Put the pole just off the junction centre, looking back over the road node. This placement is synthetic.
    const sx = n.index % 2 ? -1 : 1, sz = n.index % 4 > 1 ? -1 : 1;
    const spot = [POLE, ...POLE_SPOTS].find(([ox, oz]) => free(n.x + ox * sx, n.z + oz * sz));
    if (!spot) return [];
    const x = n.x + spot[0] * sx, z = n.z + spot[1] * sz;
    return [{ id: `junction:${key}:${n.index}`, kind: 'junction', x, z, targetX: n.x, targetZ: n.z,
      heading: Math.atan2(n.x - x, n.z - z) }];
  });
}

/** One representative fictional camera per modeled metro station, placed by its closest listed entrance. */
export function selectMetroCameras(
  stations: readonly { id: string; name: string; x: number; z: number; entrances: readonly { x: number; z: number }[] }[],
): CameraSite[] {
  return stations.map((station): CameraSite => {
    const entrance = station.entrances.reduce<{ x: number; z: number } | null>((best, p) => {
      if (!best || Math.hypot(p.x - station.x, p.z - station.z) < Math.hypot(best.x - station.x, best.z - station.z)) return p;
      return best;
    }, null) ?? { x: station.x, z: station.z };
    // A small offset avoids placing the pole directly on the entrance marker.
    const x = entrance.x + 1.8, z = entrance.z + 1.8;
    return { id: `metro:${station.id}`, kind: 'metro', x, z, targetX: entrance.x, targetZ: entrance.z,
      heading: Math.atan2(entrance.x - x, entrance.z - z), name: station.name };
  }).sort((a, b) => a.id.localeCompare(b.id));
}

export function cameraState(effect: CameraEffect | undefined, now: number): { state: CameraState; remaining: number } {
  if (!effect || effect.until <= now) return { state: 'active', remaining: 0 };
  return { state: effect.action === 'disable' ? 'disabled' : 'loop', remaining: effect.until - now };
}

/** Keep available targets deterministic and within the inclusive 30 m phone range and clear view. */
export function visibleCameraTargets(
  targets: readonly CameraTarget[], x: number, z: number, canSee: (target: CameraTarget) => boolean,
  radius = CAMERA_HACK_RANGE,
): CameraTarget[] {
  return targets.filter((target) => Math.hypot(target.x - x, target.z - z) <= radius && canSee(target))
    .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z) || a.id.localeCompare(b.id));
}

/** A camera witnesses a point only while active, in its forward sector, within range, and unobstructed. */
export function cameraSeesPoint(
  camera: CameraSite, point: { x: number; z: number }, canSee: () => boolean = () => true,
  range = CAMERA_WITNESS_RANGE, halfFov = CAMERA_HALF_FOV,
): boolean {
  const dx = point.x - camera.x, dz = point.z - camera.z, distance = Math.hypot(dx, dz);
  if (distance < 0.01 || distance > range) return false;
  const facing = (dx * Math.sin(camera.heading) + dz * Math.cos(camera.heading)) / distance;
  return facing >= Math.cos(halfFov) && canSee();
}
