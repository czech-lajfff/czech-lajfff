import { TREE_KINDS } from './treeKinds';
import { TREE_SHAPE } from './treeShapes';

/** úsek desky mostu: osa a → b, výšky na koncích, poloviční šířka, most (pořadí cesty z OSM) a druh provozu */
export interface DeckSeg {
  ax: number; az: number; bx: number; bz: number; ha: number; hb: number; hw: number; way?: number; rail?: boolean;
  /** výšky rohů napříč; kladná strana je (uz, −ux). Bez nich je konec napříč vodorovný. */
  haL?: number; haR?: number; hbL?: number; hbR?: number;
  id?: number;
}


/** Přístavní cesta: zábradlí jen u boku, za nímž je voda. */
export function portWaterSide(seg: DeckSeg, side: 1 | -1, isWater: (x: number, z: number) => boolean): boolean {
  const dx = seg.bx - seg.ax, dz = seg.bz - seg.az, length = Math.hypot(dx, dz);
  if (!length) return false;
  const x = (seg.ax + seg.bx) / 2, z = (seg.az + seg.bz) / 2;
  return [3, 6].some(distance => {
    const offset = side * (seg.hw + distance);
    return isWater(x + dz / length * offset, z - dx / length * offset);
  });
}

/** nejvyšší rozdíl výšky souběžných desek, které tvoří jednu mostovku (m) */
const SAME_DECK = 0.6;
/** krok vzorkování hrany a nejkratší zbytek parapetu mezi sousedními deskami (m) */
const STEP = 2, MIN_RUN = 3;
/** Přípustná odchylka DMR při napojení desky na břeh; větší vzdušný skok už musí mít nájezd. */
export const GROUND_JOIN_GAP = 2.5;
/** Pontoon freeboard; low bridges and short approaches do not need large-vessel clearance. */
export const LOW_DECK_CLEARANCE = 1.1;
export const FLOATING_FREEBOARD = 1.1;
/** Příčný profil na řece běžně drží 6,5 m; na zdrži Troja se počítá s ověřenou podjezdnou výškou 7 m. */
export function bridgeClearance(poolId?: string, lowDeck = false): number {
  return lowDeck ? LOW_DECK_CLEARANCE : poolId === 'troja' ? 7 : 6.5;
}

/** Elevation of a low floating landing above its local water level. */
export function floatingDeckHeight(waterLevel: number): number {
  return waterLevel + FLOATING_FREEBOARD;
}

/** Flat landing aligned with the route axis at a free endpoint. */
export function floatingLanding(x: number, z: number, inwardX: number, inwardZ: number, height: number,
  halfWidth: number, length = 1.5): DeckSeg | null {
  const span = Math.hypot(inwardX, inwardZ);
  if (span < 1e-6 || !Number.isFinite(height) || !(length > 0) || !(halfWidth > 0)) return null;
  const ux = -inwardX / span, uz = -inwardZ / span;
  return { ax: x, az: z, bx: x + ux * length, bz: z + uz * length, ha: height, hb: height, hw: halfWidth };
}

/** Flat treads for an OSM stairway or a short approach too steep for a walkable ramp. */
export function stairTreads(seg: DeckSeg, treadDepth = 0.45, maxRise = 0.08): DeckSeg[] {
  const length = Math.hypot(seg.bx - seg.ax, seg.bz - seg.az);
  if (length < 1e-6 || !(treadDepth > 0) || !(maxRise > 0)) return [];
  const count = Math.max(1, Math.ceil(length / treadDepth), Math.ceil(Math.abs(seg.hb - seg.ha) / maxRise));
  const dx = (seg.bx - seg.ax) / count, dz = (seg.bz - seg.az) / count;
  return Array.from({ length: count }, (_, i) => {
    const to = (i + Number(seg.hb >= seg.ha)) / count, h = seg.ha + (seg.hb - seg.ha) * to;
    return { ...seg, ax: seg.ax + dx * i, az: seg.az + dz * i, bx: seg.ax + dx * (i + 1), bz: seg.az + dz * (i + 1), ha: h, hb: h };
  });
}

/** Discrete tread surface used by collision; the rise between adjacent treads never exceeds 8 cm. */
export function stairFloor(seg: DeckSeg, treadDepth = 0.45, maxRise = 0.08): (x: number, z: number) => number | null {
  const dx = seg.bx - seg.ax, dz = seg.bz - seg.az, length = Math.hypot(dx, dz);
  if (length < 1e-6 || !(treadDepth > 0) || !(maxRise > 0)) return () => null;
  const count = Math.max(1, Math.ceil(length / treadDepth), Math.ceil(Math.abs(seg.hb - seg.ha) / maxRise));
  const l2 = length * length;
  return (x, z) => {
    const raw = ((x - seg.ax) * dx + (z - seg.az) * dz) / l2;
    const cap = 0.3 / length;
    if (raw < -cap || raw > 1 + cap) return null;
    const t = Math.max(0, Math.min(1, raw)), px = seg.ax + dx * t, pz = seg.az + dz * t;
    if (Math.hypot(x - px, z - pz) > seg.hw + 0.3) return null;
    const step = Math.min(count - 1, Math.floor(t * count));
    return seg.ha + (seg.hb - seg.ha) * ((step + Number(seg.hb >= seg.ha)) / count);
  };
}

export function deckMeetsGround(deck: number, ground: number): boolean {
  return Number.isFinite(deck) && Number.isFinite(ground) && Math.abs(deck - ground) <= GROUND_JOIN_GAP;
}

/** Prefer the lower of nearly coincident decks to avoid seams from float-rounding at shared profiles. */
export function mergeDeckHeight(current: number | null, candidate: number, tolerance = 0.01): number {
  if (current === null) return candidate;
  return Math.abs(current - candidate) <= tolerance ? Math.min(current, candidate) : Math.max(current, candidate);
}

/** Prodlouží volný konec lávky nad vodou po její ose až na bezpečně dosažitelný břeh. */
export function bankApproach(
  x: number, z: number, inwardX: number, inwardZ: number, waterLevel: number,
  supported: (x: number, z: number) => boolean, groundAt: (x: number, z: number) => number,
  maxDistance = 180, slope = 0.12, clearance = 6.5,
): number[] | null {
  const len = Math.hypot(inwardX, inwardZ);
  if (len < 1e-6 || !Number.isFinite(waterLevel)) return null;
  const ux = -inwardX / len, uz = -inwardZ / len, deck = waterLevel + clearance;
  let distance = 8;
  for (; distance <= maxDistance; distance += 4) {
    const px = x + ux * distance, pz = z + uz * distance;
    if (supported(px, pz) && Math.abs(groundAt(px, pz) - deck) <= slope * distance + 0.35) break;
  }
  if (distance > maxDistance) return null;
  const out: number[] = [];
  for (let d = 8; d < distance; d += 8) out.push(x + ux * d, z + uz * d);
  out.push(x + ux * distance, z + uz * distance);
  return out;
}

/** leží bod nad úsekem `s` (bez půlkruhu za jeho konci) a je tam deska zhruba ve výšce `y`? */
function covers(s: DeckSeg, x: number, z: number, y: number, tolerance = SAME_DECK): boolean {
  const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz || 1;
  const t = ((x - s.ax) * dx + (z - s.az) * dz) / l2;
  if (t < 0 || t > 1) return false;
  return Math.hypot(x - s.ax - dx * t, z - s.az - dz * t) <= s.hw && Math.abs(s.ha + (s.hb - s.ha) * t - y) <= tolerance;
}

/** leží bod ve vozovce desky `s` (poloviční šířka `half`), jejíž povrch je nad `y`, ale níž než vršek zábradlí postaveného v `y`? */
function pierces(s: DeckSeg, half: number, x: number, z: number, y: number): boolean {
  const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz || 1;
  const t = ((x - s.ax) * dx + (z - s.az) * dz) / l2;
  if (t < 0 || t > 1) return false;
  const above = s.ha + (s.hb - s.ha) * t - y;
  return above > 0.05 && above < 1.05 && Math.hypot(x - s.ax - dx * t, z - s.az - dz * t) < half;
}

/**
 * Části hrany desky, kam patří parapet nebo zábradlí: intervaly t ∈ ⟨0; 1⟩ podél úseku. OSM vede směry, chodníky
 * a cyklopruhy jednoho mostu jako samostatné cesty; hrana, za kterou navazuje deska jiné cesty ve stejné výšce, je
 * uvnitř mostovky a parapet nemá. `side` = 1 pro stranu (uz, −ux), kterou `sideWall` staví s kladným odsazením,
 * `near` = úseky v okolí bodu. Desky železnice (`rail`) mostovku s chodníkem netvoří.
 */
export function outerEdge(seg: DeckSeg, side: 1 | -1, near: (x: number, z: number) => readonly DeckSeg[],
  asphalt: (s: DeckSeg) => number = () => 0): [number, number][] {
  const dx = seg.bx - seg.ax, dz = seg.bz - seg.az, len = Math.hypot(dx, dz);
  if (len < 1e-6) return [];
  const nx = (dz / len) * side, nz = (-dx / len) * side;
  const n = Math.max(1, Math.round(len / STEP));
  const open = (k: number) => {
    const t = (k + 0.5) / n, y = seg.ha + (seg.hb - seg.ha) * t;
    // zábradlí nižší desky, které by trčelo z vozovky vyšší, by v ní stálo jako klín; chodníků a krajů se to netýká
    const rx = seg.ax + dx * t + nx * (seg.hw - 0.25), rz = seg.az + dz * t + nz * (seg.hw - 0.25);
    if (near(rx, rz).some((s) => s !== seg && s.way !== seg.way && !s.rail && pierces(s, asphalt(s), rx, rz, y))) return false;
    for (const o of [0.1, 0.5]) {
      const x = seg.ax + dx * t + nx * (seg.hw + o), z = seg.az + dz * t + nz * (seg.hw + o);
      if (near(x, z).some((s) => s !== seg && s.way !== seg.way && !s.rail && covers(s, x, z, y))) return false;
    }
    return true;
  };
  const out: [number, number][] = [];
  let from = -1;
  for (let k = 0; k <= n; k++) {
    const o = k < n && open(k);
    if (o && from < 0) from = k;
    if (!o && from >= 0) {
      // krátký zbytek uvnitř mostovky (zalomení sousední cesty) vynechat, na konci úseku může pokračovat dál
      if (from === 0 || k === n || ((k - from) / n) * len >= MIN_RUN) out.push([from / n, k / n]);
      from = -1;
    }
  }
  return out;
}

/**
 * Části hrany nad volnou hloubkou (pro desky na opěrných zdech): zábradlí nepatří tam, kde je hned za hranou zem v úrovni
 * desky, ani na plochu sousední desky, se kterou se úsek kříží nebo na ni plynule navazuje. Tvar výsledku jako `outerEdge`.
 */
export function dropEdge(seg: DeckSeg, side: 1 | -1, near: (x: number, z: number) => readonly DeckSeg[], ground: (x: number, z: number) => number, plateAt: (x: number, z: number) => number | null): [number, number][] {
  const dx = seg.bx - seg.ax, dz = seg.bz - seg.az, len = Math.hypot(dx, dz), out: [number, number][] = [];
  if (len < 1e-6) return out;
  const nx = (dz / len) * side, nz = (-dx / len) * side, n = Math.max(1, Math.round(len));
  let start = -1;
  for (let k = 0; k <= n; k++) {
    const t = (k + 0.5) / n, y = seg.ha + (seg.hb - seg.ha) * t;
    const x = seg.ax + dx * t + nx * (seg.hw + 0.6), z = seg.az + dz * t + nz * (seg.hw + 0.6);
    const free = k < n && ground(x, z) <= y - 0.6 && !(Math.abs((plateAt(x, z) ?? Infinity) - y) <= 1) && !near(x, z).some((s) => s !== seg && s.way !== seg.way && !s.rail && covers(s, x, z, y, 1));
    if (free && start < 0) start = k;
    if (!free && start >= 0) {
      // metrový zbytek uprostřed úseku by byl jen osamocený kousek zábradlí
      if (start === 0 || k === n || k - start > 1) out.push([start / n, k / n]);
      start = -1;
    }
  }
  return out;
}

/** část úseku desky mezi t0 a t1 */
export function subSeg(s: DeckSeg, t0: number, t1: number): DeckSeg {
  const at = (a: number, b: number, t: number) => a + (b - a) * t;
  return { ...s, ax: at(s.ax, s.bx, t0), az: at(s.az, s.bz, t0), bx: at(s.ax, s.bx, t1), bz: at(s.az, s.bz, t1), ha: at(s.ha, s.hb, t0), hb: at(s.ha, s.hb, t1) };
}

/**
 * Vyřadí stromy, které by prorostly mostovkou (OSM má stromy i pod mosty, např. na Štvanici pod Hlávkovým mostem):
 * pata pod deskou a koruna nad její spodní hranou. Stromu vedle mostu, jehož koruna by prorostla zábradlím, korunu zúží po hranu desky.
 * `blocked` vyřadí i stromy, které zasahují do trati lanovky. Pole se zhustí na místě v původním pořadí, vrací nový počet.
 */
export function dropTreesThroughDecks(t: { matrices: Float32Array; infos: Float32Array; count: number; fixed: number }, deckAt: (x: number, z: number) => number | null, blocked?: (x: number, z: number, height: number) => boolean): number {
  let n = 0, fixed = 0;
  for (let i = 0; i < t.count; i++) {
    const m = i * 16, y = t.matrices[m + 13], deck = deckAt(t.matrices[m + 12], t.matrices[m + 14]);
    if (deck !== null && y < deck && y + t.infos[i * 3 + 2] > deck - 1.4) continue;
    if (blocked?.(t.matrices[m + 12], t.matrices[m + 14], t.infos[i * 3 + 2])) continue;
    if (i < t.fixed) fixed++;
    const k = crownFit(t.matrices, m, t.infos[i * 3], t.infos[i * 3 + 2], deckAt);
    if (k < 1) for (const c of [0, 2, 8, 10]) t.matrices[m + c] *= k;
    if (n !== i) { t.matrices.copyWithin(n * 16, m, m + 16); t.infos.copyWithin(n * 3, i * 3, i * 3 + 3); }
    n++;
  }
  t.count = n;
  t.fixed = fixed;
  return n;
}

/** nejužší koruna proti původní; užší by u stromu s kmenem těsně u desky vypadala jako tyč */
const MIN_CROWN = .45;

/** Kolikrát zúžit korunu stromu, který stojí vedle desky a sahá do ní; 1 = nechat. */
function crownFit(matrices: Float32Array, m: number, kind: number, height: number, deckAt: (x: number, z: number) => number | null): number {
  const radius = (TREE_SHAPE[TREE_KINDS[kind]]?.radius ?? 0) * Math.hypot(matrices[m], matrices[m + 2]);
  const x = matrices[m + 12], y = matrices[m + 13], z = matrices[m + 14];
  const deckAround = (d: number) => {
    for (let a = 0; a < 16; a++) {
      const deck = deckAt(x + Math.cos(a * Math.PI / 8) * d, z + Math.sin(a * Math.PI / 8) * d);
      // deska nad patou, ale pod vrcholem koruny
      if (deck !== null && deck > y + 1 && deck < y + height) return true;
    }
    return false;
  };
  // levný test na dvou kružnicích, přesnou vzdálenost hledej jen u stromů, které desku opravdu mají v dosahu
  if (radius <= 0 || !(deckAround(radius) || deckAround(radius / 2))) return 1;
  // poslední krok leží na obvodu koruny, jinak by unikla deska jen o pár centimetrů uvnitř něj
  for (let d = .25; d < radius + .25; d += .25) if (deckAround(Math.min(d, radius))) return Math.max(MIN_CROWN, (Math.min(d, radius) - .25) / radius);
  return 1;
}

/** Podélná a příčná souřadnice vůči přímé ose pole (metry, bez ořezu na koncích). */
export function deckFrame(ax: number, az: number, bx: number, bz: number) {
  const length = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / length, uz = (bz - az) / length;
  return {
    length, ux, uz, station: (x: number, z: number) => (x - ax) * ux + (z - az) * uz,
    offset: (x: number, z: number) => (x - ax) * uz - (z - az) * ux
  };
}
