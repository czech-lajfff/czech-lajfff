/** Geometrie vchodů do Places. Všechny souřadnice jsou lokální metry (x,z). */
import { clamp01 } from '../core/util';

export interface DoorCandidate {
  /** poloha interakce na straně hráče */
  x: number;
  z: number;
  /** projekce na obrys budovy */
  wallX: number;
  wallZ: number;
  /** jednotková normála ven z půdorysu */
  nx: number;
  nz: number;
  /** vzdálenost od POI k projekci (řazení stran) */
  distance: number;
  edge: number;
  t: number;
}

export interface DoorPlacement extends DoorCandidate {
  source: 'preserved' | 'side' | 'outline';
}

export interface DoorPlacementOptions {
  /** stará poloha vypočtená směrem od stěny k POI; zachovej ji, pokud už byla dosažitelná */
  legacy?: DoorCandidate | null;
  canKeepLegacy?: (candidate: DoorCandidate) => boolean;
  offset?: number;
  maxSides?: number;
  maxOutlineSamples?: number;
  outlineSpacing?: number;
}

const DEFAULT_OFFSET = 0.9;
const DEFAULT_MAX_SIDES = 8;
const DEFAULT_OUTLINE_SAMPLES = 32;
const DEFAULT_OUTLINE_SPACING = 0.75;
const EPSILON = 1e-8;

/** Původní výběr nejbližší hrany a normály mířící k POI; zachováme jeho polohu, když už funguje. */
export function nearestPoiFacingSide(p: ArrayLike<number>, x: number, z: number, offset = DEFAULT_OFFSET): DoorCandidate | null {
  if (p.length < 6) return null;
  let best: DoorCandidate | null = null;
  for (let edge = 0; edge < p.length / 2; edge++) {
    const ax = p[2 * edge], az = p[2 * edge + 1];
    const next = (edge + 1) % (p.length / 2);
    const bx = p[2 * next], bz = p[2 * next + 1];
    const dx = bx - ax, dz = bz - az, length2 = dx * dx + dz * dz;
    if (length2 < EPSILON) continue;
    const t = clamp01(((x - ax) * dx + (z - az) * dz) / length2);
    const wallX = ax + dx * t, wallZ = az + dz * t;
    const distance = Math.hypot(x - wallX, z - wallZ);
    if (best && distance >= best.distance) continue;
    const invLength = 1 / Math.sqrt(length2);
    let nx = dz * invLength, nz = -dx * invLength;
    if ((x - wallX) * nx + (z - wallZ) * nz < 0) { nx = -nx; nz = -nz; }
    best = { x: wallX + nx * offset, z: wallZ + nz * offset, wallX, wallZ, nx, nz, distance, edge, t };
  }
  return best;
}

/** Nejbližší omezený počet vnějších stěn; normála vychází z vinutí půdorysu, ne z polohy POI. */
export function exteriorSideCandidates(
  p: ArrayLike<number>, x: number, z: number,
  options: { offset?: number; maxCandidates?: number } = {},
): DoorCandidate[] {
  const winding = Math.sign(signedArea(p));
  if (p.length < 6 || !winding) return [];
  const offset = options.offset ?? DEFAULT_OFFSET;
  const candidates: DoorCandidate[] = [];
  for (let edge = 0; edge < p.length / 2; edge++) {
    const ax = p[2 * edge], az = p[2 * edge + 1];
    const next = (edge + 1) % (p.length / 2);
    const bx = p[2 * next], bz = p[2 * next + 1];
    const dx = bx - ax, dz = bz - az, length2 = dx * dx + dz * dz;
    if (length2 < EPSILON) continue;
    const t = clamp01(((x - ax) * dx + (z - az) * dz) / length2);
    const wallX = ax + dx * t, wallZ = az + dz * t;
    const length = Math.sqrt(length2);
    const nx = winding * dz / length, nz = -winding * dx / length;
    candidates.push({
      x: wallX + nx * offset, z: wallZ + nz * offset, wallX, wallZ, nx, nz,
      distance: Math.hypot(x - wallX, z - wallZ), edge, t,
    });
  }
  candidates.sort(compareCandidates);
  return candidates.slice(0, Math.max(0, options.maxCandidates ?? DEFAULT_MAX_SIDES));
}

/** Rovnoměrné omezené vzorky vnějšího obrysu pro případ, kdy jsou zablokované všechny nejbližší stěny. */
export function outlineCandidates(
  p: ArrayLike<number>, x: number, z: number,
  options: { offset?: number; maxCandidates?: number; spacing?: number } = {},
): DoorCandidate[] {
  const winding = Math.sign(signedArea(p));
  if (p.length < 6 || !winding) return [];
  const edgeCount = p.length / 2;
  const edges: { ax: number; az: number; dx: number; dz: number; length: number; start: number; edge: number }[] = [];
  let perimeter = 0;
  for (let edge = 0; edge < edgeCount; edge++) {
    const ax = p[2 * edge], az = p[2 * edge + 1];
    const next = (edge + 1) % edgeCount;
    const dx = p[2 * next] - ax, dz = p[2 * next + 1] - az;
    const length = Math.hypot(dx, dz);
    if (length < EPSILON) continue;
    edges.push({ ax, az, dx, dz, length, start: perimeter, edge });
    perimeter += length;
  }
  if (!edges.length || perimeter < EPSILON) return [];

  const maxCandidates = Math.max(0, Math.floor(options.maxCandidates ?? DEFAULT_OUTLINE_SAMPLES));
  if (!maxCandidates) return [];
  const spacing = Math.max(0.25, options.spacing ?? DEFAULT_OUTLINE_SPACING);
  const count = Math.min(maxCandidates, Math.max(edges.length, Math.ceil(perimeter / spacing)));
  const offset = options.offset ?? DEFAULT_OFFSET;
  const candidates: DoorCandidate[] = [];
  let edgeIndex = 0;
  for (let i = 0; i < count; i++) {
    const along = (i * perimeter) / count;
    while (edgeIndex < edges.length - 1 && along >= edges[edgeIndex].start + edges[edgeIndex].length) edgeIndex++;
    const e = edges[edgeIndex];
    const t = clamp01((along - e.start) / e.length);
    const wallX = e.ax + e.dx * t, wallZ = e.az + e.dz * t;
    const nx = winding * e.dz / e.length, nz = -winding * e.dx / e.length;
    const doorX = wallX + nx * offset, doorZ = wallZ + nz * offset;
    candidates.push({
      x: doorX, z: doorZ, wallX, wallZ, nx, nz,
      distance: Math.hypot(x - doorX, z - doorZ), edge: e.edge, t,
    });
  }
  candidates.sort(compareCandidates);
  return candidates;
}

/** Vybere dosažitelnou původní polohu, vnější stranu nejbližších stěn nebo volné místo na obrysu. */
export function selectDoorPlacement(
  p: ArrayLike<number>, x: number, z: number, isFree: (x: number, z: number) => boolean,
  options: DoorPlacementOptions = {},
): DoorPlacement | null {
  if (options.legacy && options.canKeepLegacy?.(options.legacy)) return { ...options.legacy, source: 'preserved' };
  const offset = options.offset ?? DEFAULT_OFFSET;
  for (const candidate of exteriorSideCandidates(p, x, z, { offset, maxCandidates: options.maxSides ?? DEFAULT_MAX_SIDES })) {
    if (isFree(candidate.x, candidate.z)) return { ...candidate, source: 'side' };
  }
  for (const candidate of outlineCandidates(p, x, z, {
    offset, maxCandidates: options.maxOutlineSamples ?? DEFAULT_OUTLINE_SAMPLES,
    spacing: options.outlineSpacing ?? DEFAULT_OUTLINE_SPACING,
  })) {
    if (isFree(candidate.x, candidate.z)) return { ...candidate, source: 'outline' };
  }
  return null;
}

/** Místa, která selectDoorPlacement zkouší, ve stejném pořadí: strany, pak body podél obrysu. */
export function doorCandidates(p: ArrayLike<number>, x: number, z: number, options: DoorPlacementOptions = {}): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  selectDoorPlacement(p, x, z, (px, pz) => { out.push({ x: px, z: pz }); return false; }, options);
  return out;
}

/** Jak daleko se musí dát od dveří odejít, aby nestály v uzavřeném dvoře (m); vnitrobloky v centru měří i přes 130 m. */
export const WALK_OUT = 150;

/**
 * Množina buněk mřížky po blocích 32 × 32. Obyčejný Set se u velkého dvora (přes 100 000 buněk) při růstu celý
 * přestavuje, což samo zabere několik milisekund snímku.
 */
export class CellSet {
  private blocks = new Map<number, Uint8Array>();
  size = 0;

  private block(i: number, j: number, level: number): number {
    return ((level + 2048) * 2 ** 20 + (i >> 5)) * 2 ** 20 + (j >> 5);
  }

  has(i: number, j: number, level = 0): boolean {
    return this.blocks.get(this.block(i, j, level))?.[(i & 31) * 32 + (j & 31)] === 1;
  }

  /** false = buňka už v množině byla */
  add(i: number, j: number, level = 0): boolean {
    const key = this.block(i, j, level), at = (i & 31) * 32 + (j & 31);
    let cells = this.blocks.get(key);
    if (!cells) this.blocks.set(key, cells = new Uint8Array(1024));
    if (cells[at]) return false;
    cells[at] = 1;
    this.size++;
    return true;
  }
}

/** Místa stejného dvora sdílejí výsledek; buňka je menší než průměr postavy, přes zeď se tedy nesloučí. */
const shared = (v: number) => Math.round(v / 0.4);
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
/** Výška odliší most od břehu pod ním. */
const levelOf = (y: number) => Math.round(y / 2);

/**
 * Dá se z místa odejít aspoň `WALK_OUT` metrů? Šíří se po mřížce od nejvzdálenějších míst, volné prostranství proto
 * pozná po pár stovkách kroků. `stand` vrátí výšku země, na kterou se dá z výšky `y` vkročit, jinak null.
 * `court` si pamatuje prohledaná místa bez východu, `street` místa, odkud se odejít dá; platí, dokud se nezmění kolize,
 * a do té doby je může sdílet víc hledání. Generátor přeruší práci, aby se vešla do rozpočtu snímku.
 */
export function* walksOut(stand: (x: number, z: number, y: number) => number | null, x: number, z: number, y: number,
  court: CellSet, street = new CellSet()): Generator<void, boolean> {
  if (court.has(shared(x), shared(z), levelOf(y))) return false;
  if (street.has(shared(x), shared(z), levelOf(y))) return true;
  let been: number[] = [], out = false;
  // Hrubá mřížka přehlédne mezeru mezi stoly předzahrádky, uzavření proto potvrdí až jemná.
  for (const step of [0.5, 0.2]) {
    // trojice i, j, výška podle vzdálenosti po metrech
    const seen = new CellSet(), rings: number[][] = [[0, 0, y]];
    seen.add(0, 0);
    been = [];
    for (let far = 0, n = 1; far >= 0 && !out; n++) {
      const ring = rings[far];
      if (!ring?.length) { far--; continue; }
      const h = ring.pop()!, j = ring.pop()!, i = ring.pop()!;
      been.push(shared(x + i * step), shared(z + j * step), levelOf(h));
      for (const [di, dj] of SIDES) {
        const a = i + di, b = j + dj;
        if (!seen.add(a, b)) continue;
        const px = x + a * step, pz = z + b * step, ground = stand(px, pz, h);
        if (ground === null) continue;
        const d = Math.hypot(a, b) * step;
        if (d >= WALK_OUT || street.has(shared(px), shared(pz), levelOf(ground))) { out = true; break; }
        const at = Math.floor(d);
        (rings[at] ??= []).push(a, b, ground);
        far = Math.max(far, at);
      }
      if (n % 8 === 0) yield;
    }
    if (out) break;
  }
  // Až po rozhodnutí: rozpracované hledání nesmí ostatním tvrdit, že je dvůr uzavřený.
  const known = out ? street : court;
  for (let k = 0; k < been.length; k += 3) {
    known.add(been[k], been[k + 1], been[k + 2]);
    if (k % 6000 === 5997) yield;
  }
  return out;
}

function compareCandidates(a: DoorCandidate, b: DoorCandidate): number {
  return a.distance - b.distance || a.edge - b.edge || a.t - b.t || a.x - b.x || a.z - b.z;
}

function signedArea(p: ArrayLike<number>): number {
  let area = 0;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    area += p[i] * p[j + 1] - p[j] * p[i + 1];
  }
  return area / 2;
}

/** Two metres of diagonal approach, with room for a step or sloped pavement at the threshold. */
export function canReachPlaceDoor(horizontalMetres: number, feetY: number, thresholdY: number): boolean {
  return horizontalMetres < 2.2 && Math.abs(feetY - thresholdY) <= 1.35;
}

/** Věž se nabízí do `maxDist` m od středu (výchozí 12 m; rozhledna na Petříně má podezdívku přes 11 m): na svahu smí být hráč výš nebo níž úměrně vzdálenosti, ze střechy vedle ne. */
export function canReachTower(horizontalMetres: number, feetY: number, baseY: number, maxDist = 12): boolean {
  return horizontalMetres < maxDist && Math.abs(feetY - baseY) <= 1.35 + horizontalMetres * 0.35;
}

/** Práh dveří na úrovni ulice. Pod mostem je to terén pod hráčem, ne mostovka nad ním. */
export function thresholdAt(collision: { groundAt(x: number, z: number, yHint?: number): { y: number; bridge?: boolean } },
  x: number, z: number, feetY: number): number {
  const street = collision.groundAt(x, z);
  return street.bridge && street.y > feetY + 1.35 ? collision.groundAt(x, z, feetY).y : street.y;
}
