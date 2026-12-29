import { deckFrame } from './bridgeEdges';
import { inStefanikLanding } from './stefanikLanding';

// Návrh pro horní úroveň, ne zaměření povrchu. Kontrolní řezy DI/ZPS, licence
// a meze použití: docs/IPR-STEFANIK-PROFIL.md (datový podklad © IPR Praha).
const ax = 427.7, az = -611.3;
const { ux, uz, station, offset } = deckFrame(ax, az, 390, -859.8);

/** s od jižního čela k Letné, u kladné na východ (metry hry). */
export const stefanikAxis = {
  station,
  lateral: (x: number, z: number) => -offset(x, z),
  point: (s: number, u: number): [number, number] => [ax + s * ux - u * uz, az + s * uz + u * ux],
};

// Jediná pochozí/pojízdná rovina napříč mostem. Zaokrouhlený kompromis
// vozovek a kolejí v Bpv; poslední větev už nemá souvislou kontrolu kolejí.
const GRADE = [
  [-24, 191.85], [0, 192.45], [20, 192.95], [47, 193.65], [76, 194.35],
  [110, 194.9], [143, 195.35], [175, 195.75], [210, 196.1], [244, 196.5],
  [252, 196.55], [268, 196.65], [278, 196.91], [284, 197],
] as const;

function elevation(s: number) {
  for (let i = 1; i < GRADE.length; i++) {
    const [b, high] = GRADE[i];
    if (s <= b) {
      const [a, low] = GRADE[i - 1];
      return low + (high - low) * (s - a) / (b - a);
    }
  }
  return GRADE[GRADE.length - 1][1];
}

function fade(t: number) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}

/** Parametry návrhu v metrech, včetně šikmého napojení na obě nábřeží. */
export const stefanikPlan = {
  knots: GRADE,
  south: -24, southFull: -8,
  widen: 244, wide: 260,
  halfWidth: 12.5, headWidth: 20,
  skew: 0.14, bank: 262, northFull: 280, north: 284,
  sideFull: 22, side: 90,
} as const;

/**
 * Samostatná horní plocha pro Bridges.deckAt i vrcholy geometrie. Mimo ni null.
 * heightAt čte původní terén v lokálních metrech, nikdy Collision.groundAt.
 * Nezvedá DMR pod mostem; výběr patra podle yHint zůstává na Collision.
 */
export function stefanikProfile(terrain: {
  waterLevelAsl: number;
  heightAt: (x: number, z: number) => number;
}) {
  const p = stefanikPlan;
  // Rezerva jen na zaokrouhlení po obousměrném převodu souřadnic hran.
  const eps = 1e-8;
  function deckAt(x: number, z: number): number | null {
    const s = station(x, z), u = -offset(x, z), side = Math.abs(u);
    // Kolmá vzdálenost v měřítku staničení; jižní hrana větví musí zůstat
    // severně od dolní silnice, která kříží osu přibližně v s = 260.
    const r = s - p.skew * u;
    if (s < p.south - eps || r > p.north + eps || side > p.side + eps) return null;
    const growth = Math.max(0, Math.min(1, (s - p.widen) / (p.wide - p.widen)));
    const width = p.halfWidth + growth * (p.headWidth - p.halfWidth);
    // Západní větev neprotahovat šikmo přes spodní nábřeží (OSM 22897804).
    const bank = r >= p.bank - eps && s >= p.wide - eps;
    if (!bank && side > width + eps && !inStefanikLanding(x, z)) return null;

    // Za posledními řezy už jde o návrh styku s herním terénem, ne o kóty DI.
    const weight = fade((s - p.south) / (p.southFull - p.south))
      * fade((p.north - r) / (p.north - p.northFull))
      * fade((p.side - side) / (p.side - p.sideFull));
    const y = elevation(s) - terrain.waterLevelAsl;
    if (weight === 1) return y;
    const ground = terrain.heightAt(x, z);
    return ground + weight * (y - ground);
  }
  return { deckAt };
}
