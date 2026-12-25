// Řazení zleva doprava ve směru OSM. Symboly šipek: vlevo 1, rovně 2, vpravo 4.
export interface LaneProfile { bus: number; cycle: number; advisory: number; park: number; back: number; turns: string[] }
export interface RoadArrow { x: number; z: number; h: number; turns: number; width: number }

/** Bez turn:lanes jen víceproudý příjezd s doloženým pokračováním i boční větví. Úhel vpravo je kladný. */
export function inferTurns(count: number, exits: number[]): number[] {
  if (count < 2 || !exits.some(a => Math.abs(a) < 0.52)) return [];
  const left = exits.some(a => a < -0.52 && a > -2.62), right = exits.some(a => a > 0.52 && a < 2.62);
  if (!left && !right) return [];
  return Array.from({ length: count }, (_, i) => 2 | (left && i === 0 ? 1 : 0) | (right && i === count - 1 ? 4 : 0));
}

/** Jedno 16bitové slovo na vrchol; žádná tabulka ani hledání cesty ve fragment shaderu. */
export function laneBits(p: LaneProfile | undefined, pkL?: number, pkR?: number): number {
  if (!p) return 0;
  const park = p.park & ((pkL ? 1 : 0) | (pkR ? 2 : 0));
  return p.bus || p.cycle || park || (p.back && p.turns.some(s => /[1-7]/.test(s))) ? p.bus | (p.cycle << 7) | (park << 9) | (p.back << 11) | (p.advisory << 14) : 0;
}
