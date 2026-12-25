// Kdo jede metrem v Ultra: složení podle vah obyvatel (`BODIES`, docs/DEMOGRAFIE.md) sedí už mezi prvními lidmi před
// kamerou, ne až v celém davu. Vybírají se semínka, takže vzhled i oblečení dává dál `generatePerson`.
// Rozdělení po úsecích navrhlo vlákno Objekty a interiéry. Čistá logika bez three.js.
import { mulberry32 } from '../core/util';
import { BODIES } from '../people/archetypes';
import { bodyOf } from '../people/generator';
import type { Occasion } from '../people/wear';

const TOTAL = BODIES.reduce((s, b) => s + b.weight, 0);

/** těla `n` cestujících: v každém úseku od začátku co nejblíž vahám `BODIES`, pořadí se mezi vlaky liší */
export function riderBodies(n: number, seed: number): number[] {
  const r = mulberry32(seed), count = BODIES.map(() => 0), start = BODIES.map(() => (r() - 0.5) * 0.9), out: number[] = [];
  for (let i = 0; i < n; i++) {
    let best = 0, lack = -Infinity;
    BODIES.forEach((b, k) => { const d = (b.weight / TOTAL) * (i + 1) - count[k] + start[k]; if (d > lack) { lack = d; best = k; } });
    count[best]++; out.push(best);
  }
  return out;
}

/** semínka cestujících od nejbližšího ke kameře */
export function riderSeeds(n: number, seed: number): number[] {
  return riderBodies(n, seed).map((body, i) => {
    let s = Math.imul(seed + i + 1, 8191) >>> 0;
    for (let k = 1; k < 600 && bodyOf(s) !== body; k++) s = (Math.imul(seed + i + 1, 8191) ^ Math.imul(k, 0x2545f491)) >>> 0;
    return s;
  });
}

/** kam cestující jede: v pracovní den ráno a odpoledne část do práce, večer někdo do divadla */
export function riderOccasion(seed: number, hour: number, dayOff: boolean): Occasion {
  const u = mulberry32(seed ^ 0x2f6e2b1)();
  if (!dayOff && (hour >= 6.5 && hour < 10 || hour >= 15.5 && hour < 19)) return u < 0.3 ? 'office' : u < 0.36 ? 'tourist' : 'everyday';
  if (hour >= 18 && hour < 23.5) return u < 0.07 ? 'evening' : u < 0.17 ? 'tourist' : 'everyday';
  return u < 0.14 ? 'tourist' : u < 0.2 && !dayOff ? 'office' : 'everyday';
}
