import { BODY_SPECS } from './carSpecs';

// The largest player-purchasable road body that can occupy an ordinary slot is the van.
// A common footprint avoids changing the answer when the rendered parked-car model changes.
export const PARKING_HALF_LENGTH = BODY_SPECS.van.length / 2 + 0.2;
export const PARKING_HALF_WIDTH = BODY_SPECS.van.width / 2 + 0.2;
export const TREE_TRUNK_RADIUS = 0.19;
const CELL = 10;
const cell = (x: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
export const parkingKey = (x: number, z: number) => `${Math.round(x * 10)},${Math.round(z * 10)}`;

/** A circular obstacle intersects an oriented parking rectangle, including its rounded corners. */
export function parkingIntersectsCircle(x: number, z: number, h: number, ox: number, oz: number, radius: number,
  sin = Math.sin(h), cos = Math.cos(h)): boolean {
  const dx = ox - x, dz = oz - z;
  const forward = dx * sin + dz * cos, side = dx * cos - dz * sin;
  const outsideLength = Math.max(0, Math.abs(forward) - PARKING_HALF_LENGTH);
  const outsideWidth = Math.max(0, Math.abs(side) - PARKING_HALF_WIDTH);
  return outsideLength * outsideLength + outsideWidth * outsideWidth <= radius * radius;
}

/** Slot index remains based on unmodified source arrays, even when some slots are temporarily suppressed. */
interface ParkingSlot { x: number; z: number; h: number; sin: number; cos: number; key: string }
const numericCell = (x: number, z: number) => (Math.floor(x / CELL) + 1048576) * 2097152 + Math.floor(z / CELL) + 1048576;
export class ParkingIndex {
  private readonly cells = new Map<number, ParkingSlot[]>();
  private readonly tiles = new Map<string, Float32Array>();
  constructor(arrays: readonly (Float32Array | undefined)[] = []) {
    arrays.forEach((cars, i) => { if (cars) this.tiles.set(String(i), cars); });
    this.rebuild();
  }
  setTile(key: string, cars?: Float32Array): void {
    if (cars) this.tiles.set(key, cars); else this.tiles.delete(key);
    this.rebuild();
  }
  private rebuild(): void {
    this.cells.clear();
    for (const cars of this.tiles.values()) for (let i = 0; i + 2 < cars.length; i += 3) {
      const x = cars[i], z = cars[i + 1], k = numericCell(x, z);
      const list = this.cells.get(k) ?? [];
      if (!this.cells.has(k)) this.cells.set(k, list);
      const h = cars[i + 2];
      list.push({ x, z, h, sin: Math.sin(h), cos: Math.cos(h), key: parkingKey(x, z) });
    }
  }
  nearby(x: number, z: number, range: number): ParkingSlot[] {
    const slots: ParkingSlot[] = [];
    for (let gx = Math.floor((x - range) / CELL); gx <= Math.floor((x + range) / CELL); gx++)
      for (let gz = Math.floor((z - range) / CELL); gz <= Math.floor((z + range) / CELL); gz++)
        for (const slot of this.cells.get((gx + 1048576) * 2097152 + gz + 1048576) ?? [])
          if (Math.hypot(slot.x - x, slot.z - z) <= range) slots.push(slot);
    return slots;
  }
  hasConflict(x: number, z: number, radius = 0): boolean {
    const range = Math.hypot(PARKING_HALF_LENGTH, PARKING_HALF_WIDTH) + radius;
    for (let gx = Math.floor((x - range) / CELL); gx <= Math.floor((x + range) / CELL); gx++)
      for (let gz = Math.floor((z - range) / CELL); gz <= Math.floor((z + range) / CELL); gz++)
        for (const slot of this.cells.get((gx + 1048576) * 2097152 + gz + 1048576) ?? [])
          if (parkingIntersectsCircle(slot.x, slot.z, slot.h, x, z, radius, slot.sin, slot.cos)) return true;
    return false;
  }
  conflicts(x: number, z: number, radius = 0): string[] {
    return [...new Set(this.nearby(x, z, Math.hypot(PARKING_HALF_LENGTH, PARKING_HALF_WIDTH) + radius)
      .filter(s => parkingIntersectsCircle(s.x, s.z, s.h, x, z, radius, s.sin, s.cos)).map(s => s.key))];
  }
}

/** Only neighbouring tiles within footprint reach can contribute intersecting trunks. */
export function parkingNeighbourKeys(cars: Float32Array, tx: number, tz: number, size: number): string[] {
  const wanted = new Set<string>(), minX = tx * size, minZ = tz * size, margin = 4;
  for (let i = 0; i + 2 < cars.length; i += 3) {
    const x = cars[i] - minX, z = cars[i + 1] - minZ;
    const xs = [0, ...(x < margin ? [-1] : []), ...(x > size - margin ? [1] : [])];
    const zs = [0, ...(z < margin ? [-1] : []), ...(z > size - margin ? [1] : [])];
    for (const dx of xs) for (const dz of zs) if (dx || dz) wanted.add(`${tx + dx},${tz + dz}`);
  }
  return [...wanted];
}

/** Bez míst, jejichž auto by zasahovalo do průjezdu tramvaje (vzdálenost od osy koleje pod 1,25 m). */
export function filterParkingTracks(cars: Float32Array, distance: (x: number, z: number) => number): Float32Array {
  const out: number[] = [];
  for (let i = 0; i + 2 < cars.length; i += 3) {
    const x = cars[i], z = cars[i + 1], h = cars[i + 2], s = Math.sin(h), c = Math.cos(h);
    let free = true;
    // půdorys osobního auta bez rezervy: podél kolejí se opravdu parkuje těsně
    for (let u = -1; free && u <= 1; u += 0.5) for (const v of [-0.92, 0.92]) {
      const l = u * 2.2;
      if (distance(x + s * l + c * v, z + c * l - s * v) < 1.25) { free = false; break; }
    }
    if (free) out.push(x, z, h);
  }
  return out.length === cars.length ? cars : Float32Array.from(out);
}

const WHEELS = [[1.35, 0.8], [1.35, -0.8], [-1.35, 0.8], [-1.35, -0.8]] as const;
/** nejmenší vzdálenost kola od vody (m) */
export const PARKING_SHORE = 0.5;
const RING = Array.from({ length: 8 }, (_, k) => [Math.cos(k * Math.PI / 4) * PARKING_SHORE, Math.sin(k * Math.PI / 4) * PARKING_SHORE] as const);

interface Shore { rings: readonly ArrayLike<number>[]; box: number[] }
/** obrysy a ostrovy vodních ploch s obdélníkem, ať se vzdálené plochy hned přeskočí */
export function shoreRings(areas: readonly { k: string; p: ArrayLike<number>; holes?: readonly ArrayLike<number>[] }[]): Shore[] {
  return areas.filter((a) => a.k === 'water').map(({ p, holes = [] }) => {
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i + 1 < p.length; i += 2) { box[0] = Math.min(box[0], p[i]); box[1] = Math.min(box[1], p[i + 1]); box[2] = Math.max(box[2], p[i]); box[3] = Math.max(box[3], p[i + 1]); }
    return { rings: [p, ...holes], box };
  });
}

/** hrany [ax, az, bx, bz] plochy, které mohou rozhodnout pro body v obdélníku: ostatní leží nad, pod nebo vlevo od něj */
function shoreEdges({ rings }: Shore, minX: number, minZ: number, maxZ: number): number[] {
  const out: number[] = [];
  for (const p of rings) for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
    if (Math.max(p[j], p[i]) > minX && Math.max(p[j + 1], p[i + 1]) > minZ && Math.min(p[j + 1], p[i + 1]) < maxZ) out.push(p[j], p[j + 1], p[i], p[i + 1]);
  return out;
}

/** Je bod uvnitř plochy dané hranami nebo do `r` metrů od její hrany? */
function nearWater(e: readonly number[], x: number, z: number, r: number): boolean {
  let inside = false;
  for (let i = 0; i < e.length; i += 4) {
    const ax = e[i], az = e[i + 1], dx = e[i + 2] - ax, dz = e[i + 3] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    if ((ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2 < r * r) return true;
    if ((az > z) !== (az + dz > z) && x < ax + dx * (z - az) / dz) inside = !inside;
  }
  return inside;
}

/**
 * Bez míst, kde by některé kolo stálo pod hladinou řeky nebo do půl metru od vody. Hranu vody dává výška terénu proti
 * hladině řeky i obrys vodních ploch (`shoreRings`), u rybníků a potoků jen ten.
 */
export function filterParkingWater(cars: Float32Array, water: readonly Shore[],
  height: (x: number, z: number) => number, level: (x: number, z: number) => number | undefined): Float32Array {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i + 2 < cars.length; i += 3) {
    minX = Math.min(minX, cars[i] - 3); maxX = Math.max(maxX, cars[i] + 3);
    minZ = Math.min(minZ, cars[i + 1] - 3); maxZ = Math.max(maxZ, cars[i + 1] + 3);
  }
  const shores = water.filter(({ box: b }) => maxX > b[0] && maxZ > b[1] && minX < b[2] && minZ < b[3])
    .map((shore) => ({ box: shore.box, edges: shoreEdges(shore, minX, minZ, maxZ) }));
  const out: number[] = [];
  for (let i = 0; i + 2 < cars.length; i += 3) {
    const x = cars[i], z = cars[i + 1], h = cars[i + 2], s = Math.sin(h), c = Math.cos(h), y = level(x, z);
    const close = shores.filter(({ box: b }) => x > b[0] - 3 && z > b[1] - 3 && x < b[2] + 3 && z < b[3] + 3);
    const wet = (y !== undefined || close.length > 0) && WHEELS.some(([l, v]) => {
      const wx = x + s * l + c * v, wz = z + c * l - s * v;
      return (y !== undefined && (height(wx, wz) < y || RING.some(([a, b]) => height(wx + a, wz + b) < y)))
        || close.some(({ edges }) => nearWater(edges, wx, wz, PARKING_SHORE));
    });
    if (!wet) out.push(x, z, h);
  }
  return out.length === cars.length ? cars : Float32Array.from(out);
}

/** Drop mapped slots intersecting the physical trunks of mapped trees, including neighbouring tiles. */
export function filterParkingTrees(cars: Float32Array, trees: readonly Float32Array[]): Float32Array {
  if (!cars.length || !trees.some(t => t.length)) return cars;
  const treeCells = new Map<string, { x: number; z: number }[]>();
  for (const coords of trees) for (let i = 0; i + 1 < coords.length; i += 2) {
    const x = coords[i], z = coords[i + 1], key = cell(x, z), list = treeCells.get(key) ?? [];
    if (!treeCells.has(key)) treeCells.set(key, list);
    list.push({ x, z });
  }
  const out: number[] = [];
  for (let i = 0; i + 2 < cars.length; i += 3) {
    const x = cars[i], z = cars[i + 1], h = cars[i + 2], gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
    let hit = false;
    for (let dx = -1; dx <= 1 && !hit; dx++) for (let dz = -1; dz <= 1 && !hit; dz++)
      for (const tree of treeCells.get(`${gx + dx},${gz + dz}`) ?? [])
        if (parkingIntersectsCircle(x, z, h, tree.x, tree.z, TREE_TRUNK_RADIUS)) { hit = true; break; }
    if (!hit) out.push(x, z, h);
  }
  return out.length === cars.length ? cars : Float32Array.from(out);
}
