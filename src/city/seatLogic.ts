// Sedící lidé na lavičkách a u stolků zahrádek (#213, část #202): čistá logika míst k sezení a obsazenosti.
// Místa se odvozují z mobiliáře z OSM (`TileData.furn`, modely v furnitureModels.ts), obsazenost je
// deterministická podle místa a půlhodiny, takže se lidé nestřídají s každým průchodem kolem.
import { hash01, smoothstep } from '../core/util';
import type { FurnKind } from './furnitureModels';

/** místo k sezení: poloha počátku postavy (pod pánví), natočení a výška sedáku nad zemí */
export interface Seat { x: number; z: number; heading: number; top: number;
  /** leží na lehátku (hlava v −z místa, nohy v +z), naznak na dece, nebo na ní sedí opřený o ruce; bez údaje sedí na sedáku */
  pose?: 'lie' | 'flat' | 'rest';
  /** u vody: za koupacího počasí v plavkách (jen dospělí), jinak v letním */
  dress?: 'swim' }

/** lavička: tři místa podél sedáku, sedák ve výšce 0,5 m, pánev u opěradla (lokální −z), pohled na +z */
const BENCH_SLOTS = [-0.55, 0, 0.55];
const BENCH_TOP = 0.5;
const BENCH_BACK = -0.02;
/** stolek zahrádky: dvě židle podél stolku (lokální ±x), sedák 0,47 m, pánev blíž opěradlu, pohled ke stolku */
const CHAIR_X = 0.68;
const CHAIR_TOP = 0.47;

/** druhy mobiliáře s místy k sezení */
export const SEAT_KINDS: ReadonlySet<FurnKind> = new Set<FurnKind>(['bench', 'cafe_table']);

/**
 * Místa k sezení kusu mobiliáře v (x, z) s natočením h (model kouká na lokální +z, ta míří do (sin h, cos h);
 * lokální +x je (cos h, −sin h)).
 */
export function seatsOf(kind: FurnKind, x: number, z: number, h: number): Seat[] {
  const fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
  if (kind === 'bench') {
    return BENCH_SLOTS.map((s) => ({ x: x + rx * s + fx * BENCH_BACK, z: z + rz * s + fz * BENCH_BACK, heading: h, top: BENCH_TOP }));
  }
  if (kind === 'cafe_table') {
    return [-1, 1].map((sx) => ({ x: x + rx * sx * CHAIR_X, z: z + rz * sx * CHAIR_X, heading: Math.atan2(-sx * rx, -sx * rz), top: CHAIR_TOP }));
  }
  return [];
}

/** podmínky pro obsazenost */
export interface SeatWeather {
  /** teplota °C */
  temp: number;
  /** déšť 0–1 */
  rain: number;
  /** sněžení 0–1 */
  snow: number;
  /** ležící sníh 0–1 */
  snowCover?: number;
  /** rychlost větru, m/s */
  wind?: number;
}


/**
 * Podíl obsazených míst. Zahrádky: otevřeno zhruba 9–23 h, nejvíc v poledne a večer; v dešti skoro prázdné.
 * Lavičky: přes den, nejvíc odpoledne; po 22. hodině, v mrazu a na sněhu jen výjimečně někdo. Vítr ubírá na pocitové
 * teplotě (zahrádky mají sezónu zvlášť, `gardenSeason`).
 */
export function seatOccupancy(kind: FurnKind, hours: number, w: SeatWeather): number {
  const h = ((hours % 24) + 24) % 24;
  const wet = Math.max(w.rain, w.snow);
  if (kind === 'cafe_table') {
    const open = smoothstep(8.5, 10, h) * (1 - smoothstep(22.5, 23.5, h));
    const peak = 0.3 + 0.25 * Math.exp(-(((h - 12.8) / 1.6) ** 2)) + 0.3 * Math.exp(-(((h - 19) / 2.2) ** 2));
    const warm = 0.35 + 0.65 * smoothstep(6, 18, w.temp);
    return open * peak * warm * (1 - 0.92 * smoothstep(0.05, 0.4, wet));
  }
  if (kind === 'bench') {
    const day = smoothstep(6.5, 9, h) * (1 - smoothstep(20, 22.5, h));
    const peak = 0.2 + 0.2 * Math.exp(-(((h - 15) / 3) ** 2));
    const night = 0.008;
    const warm = smoothstep(3, 18, w.temp - 0.7 * Math.max(0, (w.wind ?? 0) - 3));
    return (night + day * peak) * (0.05 + 0.95 * warm) * (1 - 0.95 * smoothstep(0.05, 0.3, wet)) * (1 - 0.7 * smoothstep(0.02, 0.15, w.snowCover ?? 0));
  }
  return 0;
}

/** Kdo na lavičce sedí: pro každé ze tří míst posun podél sedáku (m) a natočení (rad), nebo nic. */
export type BenchParty = readonly ({ shift: number; turn: number } | null)[];
const EMPTY: BenchParty = [null, null, null];

/**
 * Obsazení lavičky v úseku `period`: nejčastěji jednotlivec nebo dvojice, která patří k sobě, občas dva cizí
 * na krajích a výjimečně tři. V průměru sedí `p` × 3 lidí, plné parky ale nechávají třetinu laviček volnou.
 */
export function benchParty(x: number, z: number, period: number, p: number): BenchParty {
  const key = seatKey(x, z, 7) ^ Math.imul(period + 1, 0x27d4eb2d), r = (k: number) => hash01(key ^ Math.imul(k, 0x5bd1e995));
  if (r(1) >= Math.min(0.66, (p * 3) / PARTY_MEAN)) return EMPTY;
  const kind = r(2), jitter = (k: number, size: number) => (r(k) - 0.5) * 2 * size;
  const at = (k: number) => ({ shift: jitter(k, 0.07), turn: jitter(k + 1, 0.12) });
  if (kind < 0.5) { const slot = r(3) < 0.4 ? 0 : r(3) < 0.8 ? 2 : 1; return [0, 1, 2].map((i) => i === slot ? at(4) : null); }
  if (kind < 0.8) {
    // dvojice sedí u sebe a natáčí se k sobě; u svislé osy je kladné natočení doprava od lavičky (lokální +x)
    const left = r(3) < 0.5 ? 0 : 1, toward = 0.12 + 0.14 * r(6), shift = jitter(7, 0.05);
    return [0, 1, 2].map((i) => i === left ? { shift, turn: toward } : i === left + 1 ? { shift, turn: -toward } : null);
  }
  return kind < 0.93 ? [at(4), null, at(8)] : [at(4), at(8), at(12)];
}
const PARTY_MEAN = 0.5 + 0.3 * 2 + 0.13 * 2 + 0.07 * 3;

/** délka úseku, po který je místo obsazené stejně (s): půl hodiny */
export const SEAT_PERIOD = 1800;

/** klíč místa: poloha (decimetry) a pořadí místa na kusu */
export function seatKey(x: number, z: number, slot: number): number {
  return (Math.round(x * 10) * 73856093) ^ (Math.round(z * 10) * 19349663) ^ (slot * 83492791);
}

/**
 * Je místo obsazené v úseku `period` (`Math.floor(time.abs / SEAT_PERIOD)`)? U stolku sedí ve dvojici častěji
 * (druhá židle je obsazená s větší pravděpodobností, když je obsazená první).
 */
export function seatTaken(key: number, period: number, p: number, partner?: boolean): boolean {
  const r = hash01(key ^ Math.imul(period + 1, 0x27d4eb2d));
  if (partner === undefined) return r < p;
  return r < (partner ? Math.min(1, p * 1.6) : p * 0.4);
}
