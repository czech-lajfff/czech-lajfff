/** Od nejširšího výřezu po detail ulice. Nula zachovává původní pohled. */
export type MiniZoom = -1 | 0 | 1;

export function stepMiniZoom(level: MiniZoom, step: 'in' | 'out' | 'cycle'): MiniZoom {
  if (step === 'out') return level === 1 ? 0 : -1;
  if (level === 1) return step === 'cycle' ? -1 : 1;
  return level === -1 ? 0 : 1;
}

export function miniMeters(level: MiniZoom, speed: number): number {
  return (level === 1 ? 160 : level === -1 ? 400 : 260) + Math.min(500, speed * 14);
}
