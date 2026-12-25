// Kde se dá lézt po domě (#1127): okapové svody, požární žebříky a lešení. Čistá logika bez three.js.
//
// V datech OSM žebříky ani svody pro Prahu prakticky nejsou, místa se proto odvozují deterministicky
// z obrysu domu (stejná při každém načtení). Skutečné umístění na konkrétním domě neodpovídá realitě.
import { pointInRing } from '../core/util';

export type ClimbKind = 'pipe' | 'ladder' | 'scaffold';

export interface Climbable {
  readonly kind: ClimbKind;
  /** bod na líci zdi; u lešení na vnějším líci konstrukce, kde visí žebřík */
  readonly x: number;
  readonly z: number;
  /** jednotkový směr ven ze zdi */
  readonly nx: number;
  readonly nz: number;
  /** zem pod nohama a výška okapu / horní podlahy (m, světové) */
  readonly ground: number;
  readonly top: number;
  /** délka lešení podél zdi (m), běží ve směru (nz, −nx) od žebříku */
  readonly length?: number;
  /** podlahy lešení zdola nahoru */
  readonly decks?: readonly number[];
}

export interface PlanBuilding {
  readonly id: number;
  readonly p: ArrayLike<number>;
  readonly minH?: number;
  readonly t?: string;
  readonly name?: string;
  readonly flat: boolean;
}

export interface PlanProbe {
  /** výška terénu */
  height(x: number, z: number): number;
  /** střecha v bodě, nebo undefined */
  roof(x: number, z: number): number | undefined;
  /** je bod v této výšce uvnitř nějakého domu? */
  inside(x: number, z: number, y: number): boolean;
  /** leží bod na ulici (ne na dvorní cestě nebo pěšině)? */
  street?(x: number, z: number): boolean;
}

/** Kostely, památky, drobné stavby a provizoria: nic na ně nevěšet. */
const SKIP = new Set(['church', 'cathedral', 'chapel', 'synagogue', 'monastery', 'temple', 'mosque', 'castle', 'palace',
  'tower', 'monument', 'gatehouse', 'fort', 'roof', 'greenhouse', 'carport', 'kiosk', 'container', 'tent', 'shed', 'hut',
  'cabin', 'houseboat', 'ship', 'bridge', 'ruins', 'storage_tank', 'silo', 'transformer_tower', 'service', 'construction',
  'museum', 'theatre', 'train_station', 'grandstand', 'stadium', 'toilets']);

export const PIPE_MAX = 19, LADDER_MAX = 26, SCAFFOLD_MAX = 20, MIN_EAVE = 3.6;
export const SCAFFOLD_DEPTH = 0.95, SCAFFOLD_GAP = 0.22, SCAFFOLD_BAY = 2.5, DECK_STEP = 2;
/** svod, žebřík: odsazení od nároží */
const CORNER = 0.4;
/** žebřík: osa od nároží, aby štěříny visely na zdi vedle krajního okna */
const LADDER_CORNER = 0.6;
/** ulice do této vzdálenosti před stěnou z ní dělá průčelí (m) */
export const STREET_REACH = 12;

/** Stálý podíl 0–1 z čísla domu. */
export function shareOf(id: number, salt = 0): number {
  let h = (Math.imul(id | 0, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ h >>> 15, 0xc2b2ae35) >>> 0;
  return ((h ^ h >>> 13) >>> 0) / 4294967296;
}

interface Wall { ax: number; az: number; dx: number; dz: number; nx: number; nz: number; len: number }

/** Stěny delší než `min`, s normálou ven, od nejdelší. */
function wallsOf(p: ArrayLike<number>, min: number): Wall[] {
  const out: Wall[] = [];
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length, ax = p[i], az = p[i + 1], len = Math.hypot(p[j] - ax, p[j + 1] - az);
    if (len < min) continue;
    const dx = (p[j] - ax) / len, dz = (p[j + 1] - az) / len, mx = ax + dx * len / 2, mz = az + dz * len / 2;
    const flip = pointInRing(mx + dz * 0.06, mz - dx * 0.06, p) ? -1 : 1;
    out.push({ ax, az, dx, dz, nx: dz * flip, nz: -dx * flip, len });
  }
  return out.sort((a, b) => b.len - a.len);
}

/** Volno před zdí ve výšce chodce i pod okapem, terén bez srázu. */
function open(probe: PlanProbe, x: number, z: number, w: Wall, ground: number, top: number, reach: number): boolean {
  for (const d of [0.3, reach]) for (const y of [ground + 0.3, (ground + top) / 2, top - 2])
    if (probe.inside(x + w.nx * d, z + w.nz * d, y)) return false;
  return Math.abs(probe.height(x + w.nx * reach, z + w.nz * reach) - ground) < 0.7;
}

/** průčelí: do STREET_REACH před stěnou vede ulice; žebřík na střechu patří na boční zeď nebo do dvora */
const facesStreet = (probe: PlanProbe, w: Wall): boolean => !!probe.street && [0.2, 0.5, 0.8].some((t) => [2, 4.5, 7, 9.5, STREET_REACH].some((d) =>
  probe.street!(w.ax + w.dx * w.len * t + w.nx * d, w.az + w.dz * w.len * t + w.nz * d)));

/** okap: střecha těsně za lícem zdi */
function eave(probe: PlanProbe, x: number, z: number, w: Wall): number | undefined {
  return probe.roof(x - w.nx * 0.3, z - w.nz * 0.3);
}

function single(b: PlanBuilding, kind: 'pipe' | 'ladder', w: Wall, along: number, max: number, probe: PlanProbe): Climbable | null {
  const x = w.ax + w.dx * along, z = w.az + w.dz * along;
  const ground = probe.height(x + w.nx * 0.5, z + w.nz * 0.5), top = eave(probe, x, z, w);
  if (top === undefined || top - ground < MIN_EAVE || top - ground > max) return null;
  // Výlez musí mít kam dojít: střecha pokračuje i metr za hranou.
  const inner = probe.roof(x - w.nx * 1, z - w.nz * 1);
  if (inner === undefined || Math.abs(inner - top) > 1.6 || !pointInRing(x - w.nx * 1, z - w.nz * 1, b.p)) return null;
  return open(probe, x, z, w, ground, top, 0.9) ? { kind, x, z, nx: w.nx, nz: w.nz, ground, top } : null;
}

function scaffold(b: PlanBuilding, w: Wall, probe: PlanProbe): Climbable | null {
  const bays = Math.min(5, Math.floor((w.len - 0.6) / SCAFFOLD_BAY));
  if (bays < 2) return null;
  const length = bays * SCAFFOLD_BAY;
  // Směr podél zdi je (nz, −nx); začátek u rohu, ze kterého tímto směrem zeď pokračuje.
  const sign = w.dx * w.nz - w.dz * w.nx > 0 ? 1 : -1, first = sign > 0 ? (w.len - length) / 2 : (w.len + length) / 2;
  const sx = w.ax + w.dx * first, sz = w.az + w.dz * first, ux = w.nz, uz = -w.nx, out = SCAFFOLD_GAP + SCAFFOLD_DEPTH;
  let ground = Infinity, high = -Infinity, top = Infinity;
  for (let i = 0; i <= bays; i++) {
    const x = sx + ux * i * SCAFFOLD_BAY, z = sz + uz * i * SCAFFOLD_BAY;
    const g = probe.height(x + w.nx * out, z + w.nz * out), e = eave(probe, x + (i ? -ux : ux) * 0.3, z + (i ? -uz : uz) * 0.3, w);
    if (e === undefined || !open(probe, x, z, w, g, e, out + 0.9)) return null;
    ground = Math.min(ground, g); high = Math.max(high, g); top = Math.min(top, e);
  }
  if (high - ground > 0.8 || top - high < 6 || top - ground > SCAFFOLD_MAX) return null;
  const decks: number[] = [];
  // Nejvyšší podlaha kousek pod okapem, ostatní po dvou metrech dolů; pod nejnižší se projde.
  for (let y = top - 0.35; y > high + 2.05; y -= DECK_STEP) decks.unshift(y);
  const x = sx + ux * SCAFFOLD_BAY / 2 + w.nx * out, z = sz + uz * SCAFFOLD_BAY / 2 + w.nz * out;
  return { kind: 'scaffold', x, z, nx: w.nx, nz: w.nz, ground: probe.height(x + w.nx * 0.5, z + w.nz * 0.5), top: decks[decks.length - 1], length, decks };
}

/** Místa ke šplhu na jednom domě (nejvýš dvě, obvykle jedno). */
export function planClimbables(b: PlanBuilding, probe: PlanProbe): Climbable[] {
  if (b.minH || b.name || SKIP.has(b.t ?? '')) return [];
  const walls = wallsOf(b.p, 2.4);
  if (!walls.length) return [];
  if (shareOf(b.id, 1) < 0.006) for (const w of walls.slice(0, 2)) {
    const s = scaffold(b, w, probe);
    if (s) return [s];
  }
  if (b.flat) {
    // Plochá střecha má odvodnění uvnitř domu, zvenku na ni vede žebřík: spíš z boku než z průčelí.
    if (shareOf(b.id, 2) > 0.55) return [];
    for (const w of [...walls].reverse().filter((w) => !facesStreet(probe, w)).slice(0, 6)) {
      const c = single(b, 'ladder', w, Math.min(w.len / 2, LADDER_CORNER), LADDER_MAX, probe);
      if (c) return [c];
    }
    return [];
  }
  const out: Climbable[] = [];
  for (const w of walls.slice(0, 5)) {
    const near = shareOf(b.id, 3) < 0.5;
    const c = single(b, 'pipe', w, near ? CORNER : w.len - CORNER, PIPE_MAX, probe)
      ?? single(b, 'pipe', w, near ? w.len - CORNER : CORNER, PIPE_MAX, probe);
    if (c) out.push(c);
    if (out.length === 2) break;
  }
  return out;
}
