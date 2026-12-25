// Prostor kolem posluchače: podle vzdálenosti stěn vybere dozvuk a prostup zvuku za roh. Čistá logika bez WebAudio.

export type SpaceKind = 'open' | 'street' | 'square' | 'arcade' | 'room' | 'hall';

export interface SpaceParams {
  /** doba dozvuku RT60 v sekundách */
  decay: number;
  /** podíl dozvuku přimíchaný k přímému zvuku */
  wet: number;
  /** zpoždění prvního odrazu v sekundách (dvojnásobek vzdálenosti stěny / rychlost zvuku) */
  predelay: number;
  /** horní mez kmitočtu odrazů: kámen a omítka vysoké tóny pohltí */
  cutoff: number;
}

export const SPACES: Record<SpaceKind, SpaceParams> = {
  open: { decay: 0.35, wet: 0.03, predelay: 0.06, cutoff: 2600 },
  street: { decay: 0.9, wet: 0.2, predelay: 0.022, cutoff: 4200 },
  square: { decay: 1.5, wet: 0.13, predelay: 0.09, cutoff: 3200 },
  arcade: { decay: 1.1, wet: 0.36, predelay: 0.009, cutoff: 5200 },
  room: { decay: 0.45, wet: 0.16, predelay: 0.007, cutoff: 5000 },
  hall: { decay: 2.1, wet: 0.34, predelay: 0.03, cutoff: 3600 },
};

/** dosah paprsků sondy v metrech; delší vzdálenost znamená volno */
export const SPACE_REACH = 60;
const SPEED_OF_SOUND = 343;

export interface SpaceProbe {
  /** vzdálenost stěn v osmi směrech, nejvýš SPACE_REACH */
  walls: readonly number[];
  /** nad hlavou je klenba podloubí nebo průchod domem */
  covered: boolean;
  /** v budově */
  inside: boolean;
  /** v metru */
  underground: boolean;
}

export function classifySpace(p: SpaceProbe): SpaceKind {
  if (p.underground) return 'hall';
  if (p.inside) return 'room';
  if (p.covered) return 'arcade';
  const hit = p.walls.filter((d) => d < SPACE_REACH);
  if (hit.length < 3) return 'open';
  // Ulice má dvě blízké protější stěny; vzdálený dům přes náměstí je až za 18 m.
  const half = p.walls.length / 2;
  for (let i = 0; i < half; i++) if (p.walls[i] + p.walls[i + half] < 32) return 'street';
  return hit.length >= p.walls.length * 0.6 ? 'square' : 'open';
}

/** Podíl uzavření ulice 0–1: kolik směrů končí blízkou stěnou. Používá se pro okapy a odraz deště. */
export function enclosure(walls: readonly number[], near = 14): number {
  if (!walls.length) return 0;
  return walls.filter((d) => d < near).length / walls.length;
}

export type RayDistance = (x0: number, z0: number, x1: number, z1: number, y: number) => number;

/** Jeden z osmi paprsků ve výšce uší. Sonda posílá po jednom, aby se práce rozložila do více snímků. */
export function probeWall(ray: RayDistance, x: number, z: number, y: number, index: number): number {
  const a = (index / 8) * Math.PI * 2;
  return ray(x, z, x + Math.cos(a) * SPACE_REACH, z + Math.sin(a) * SPACE_REACH, y);
}

/**
 * Zakrytí zdroje zdí, 0 = přímá viditelnost, 1 = zakrytý i s okolím. Tři paprsky na střed a oba okraje zdroje dávají
 * na nároží plynulý přechod místo skoku.
 */
export function occlusion(ray: RayDistance, from: { x: number; z: number }, to: { x: number; z: number }, y: number, spread = 4): number {
  const dx = to.x - from.x, dz = to.z - from.z, len = Math.hypot(dx, dz);
  if (len < 1) return 0;
  const nx = -dz / len * spread, nz = dx / len * spread;
  let blocked = 0;
  for (const k of [0, -1, 1]) {
    const x = to.x + nx * k, z = to.z + nz * k, full = Math.hypot(x - from.x, z - from.z);
    if (ray(from.x, from.z, x, z, y) < full - 0.5) blocked++;
  }
  return blocked / 3;
}

/** Zvuk za rohem ztrácí hlavně výšky: hlasitost a mez dolní propusti pro dané zakrytí. */
export function occlusionFilter(amount: number): { gain: number; cutoff: number } {
  const a = Math.max(0, Math.min(1, amount));
  return { gain: 1 - 0.62 * a, cutoff: 16_000 * Math.pow(650 / 16_000, a) };
}

/** První odraz podle nejbližších stěn, výchozí hodnota druhu prostoru když žádná stěna není. */
export function predelayOf(kind: SpaceKind, walls: readonly number[]): number {
  if (kind !== 'street' && kind !== 'square') return SPACES[kind].predelay;
  const near = walls.filter((d) => d < SPACE_REACH);
  if (!near.length) return SPACES[kind].predelay;
  const mean = near.reduce((s, d) => s + d, 0) / near.length;
  return Math.max(0.006, Math.min(0.2, 2 * mean / SPEED_OF_SOUND));
}
