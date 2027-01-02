import type { Seg } from './Collision';
import type { WalkRail } from './walkRailGuards';
import { deckFrame } from './bridgeEdges';
import { parapetKey } from './solidParapetData';
import extras from './walkRailExtra.json';
import stored from '../data/walkRails.json';

// Zábrany nakresleného zábradlí lávek, ramp a schodů: které půlmetrové díly stojí, je spočítané předem
// (`npm run data:walkrails`, pravidlo ve walkRailGuards.ts). V souboru je jen deska, strana a úseky; výšky se berou z desky.

/** Počet půlmetrových dílů, na které se zábradlí dané délky dělí. */
export const walkRailParts = (length: number) => Math.max(1, Math.ceil(length / 0.5));

/**
 * Úsečky kolizí z úseků jednotlivých zábradlí: `runs[i]` jsou dvojice [od, do] v dílech zábradlí `rails[i]`.
 * Výška roste po celé čáře rovnoměrně, takže úsek z více dílů drží stejně jako díly po jednom.
 */
export function walkRailSegments(rails: readonly WalkRail[], runs: readonly (readonly number[] | undefined)[],
  extra: readonly (readonly number[])[] = extras): Seg[] {
  const out: Seg[] = [];
  const lerp = (p: number, q: number, t: number) => p + (q - p) * t;
  // noGrip: zábradlí stojí na desce, kdo je víc než metr pod patou (podchod, podjezd), o něj nezavadí.
  const push = (ax: number, az: number, ha: number, bx: number, bz: number, hb: number) =>
    out.push({ ax, az, bx, bz, base: ha, endBase: hb, top: ha + 1, topB: hb + 1, deckGuard: true, noGrip: true, id: -1 });
  rails.forEach(({ span: s, offset }, i) => {
    const pieces = runs[i];
    if (!pieces?.length) return;
    const { ux, uz, length } = deckFrame(s.ax, s.az, s.bx, s.bz), n = walkRailParts(length);
    for (let k = 0; k < pieces.length; k += 2) {
      const a = pieces[k] / n, b = pieces[k + 1] / n;
      push(lerp(s.ax, s.bx, a) + uz * offset, lerp(s.az, s.bz, a) - ux * offset, lerp(s.ha, s.hb, a),
        lerp(s.ax, s.bx, b) + uz * offset, lerp(s.az, s.bz, b) - ux * offset, lerp(s.ha, s.hb, b));
    }
  });
  // Nakreslená madla mimo obecnou smyčku (lávka a pěšina u Malovanky): [ax, az, pata a, bx, bz, pata b].
  for (const [ax, az, ha, bx, bz, hb] of extra) push(ax, az, ha, bx, bz, hb);
  return out;
}

/** Klíče zábradlí v pořadí kreslení; stejná deska a strana podruhé dostane pořadové číslo. */
export function walkRailKeys(rails: readonly WalkRail[]): string[] {
  const seen = new Map<string, number>();
  return rails.map((rail) => {
    const key = parapetKey({ ...rail, height: 1, halfWidth: 0 }), n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return n ? `${key}#${n}` : key;
  });
}

export function storedWalkRailGuards(rails: readonly WalkRail[]): Seg[] {
  const runs = stored.runs as unknown as Record<string, number[]>;
  return walkRailSegments(rails, walkRailKeys(rails).map((key) => runs[key]));
}
